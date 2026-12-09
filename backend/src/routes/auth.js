const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const { ConfidentialClientApplication } = require('@azure/msal-node');
const requireAuth = require('../middleware/auth');

const prisma = new PrismaClient();

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    const { password: _pw, ...userWithoutPassword } = user;

    res.json({ token, user: userWithoutPassword });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/config — runtime feature flags (no rebuild needed)
router.get('/config', (req, res) => {
  res.json({
    entraEnabled: process.env.ENTRA_LOGIN_ENABLED === 'true',
  });
});

// ── Microsoft Entra ID (Azure AD) login ───────────────────────────────────────

const ENTRA_SCOPES = ['openid', 'profile', 'email'];

function getEntraClient() {
  return new ConfidentialClientApplication({
    auth: {
      clientId: process.env.ENTRA_CLIENT_ID,
      clientSecret: process.env.ENTRA_CLIENT_SECRET,
      authority: `https://login.microsoftonline.com/${process.env.ENTRA_TENANT_ID || 'common'}`,
    },
  });
}

// GET /api/auth/entra/login — redirect to Microsoft login
router.get('/entra/login', async (req, res) => {
  const redirectUri = process.env.ENTRA_REDIRECT_URI;
  if (!redirectUri) {
    return res.status(500).json({ error: 'ENTRA_REDIRECT_URI not configured' });
  }
  try {
    const url = await getEntraClient().getAuthCodeUrl({
      scopes: ENTRA_SCOPES,
      redirectUri,
    });
    res.redirect(url);
  } catch (err) {
    console.error('[entra/login]', err.message);
    res.status(500).json({ error: 'Failed to generate Entra login URL' });
  }
});

// GET /api/auth/entra/callback — Microsoft redirects here with ?code=
router.get('/entra/callback', async (req, res) => {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const redirectUri = process.env.ENTRA_REDIRECT_URI;

  if (req.query.error) {
    console.error('[entra/callback] error from Microsoft:', req.query.error_description);
    return res.redirect(`${frontendUrl}/login?error=entra_denied`);
  }

  try {
    const result = await getEntraClient().acquireTokenByCode({
      code: req.query.code,
      scopes: ENTRA_SCOPES,
      redirectUri,
    });

    const entraId = result.uniqueId;
    const email = result.account.username;
    const name = result.account.name || email;

    // Find or create user
    let user = await prisma.user.findUnique({ where: { entraId } });

    if (!user) {
      // Try to merge with an existing account by email
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        user = await prisma.user.update({
          where: { id: existing.id },
          data: { entraId },
        });
      } else {
        // New user — no local password (random hash, cannot be used for password login)
        const dummyHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
        user = await prisma.user.create({
          data: { email, name, password: dummyHash, role: 'consultant', entraId },
        });
      }
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.redirect(`${frontendUrl}/login?token=${encodeURIComponent(token)}`);
  } catch (err) {
    console.error('[entra/callback]', err.message);
    res.redirect(`${frontendUrl}/login?error=entra_failed`);
  }
});

module.exports = router;
