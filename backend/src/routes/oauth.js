const express = require('express');
const router = express.Router();
const { google } = require('googleapis');
const { ConfidentialClientApplication } = require('@azure/msal-node');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function getGoogleOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/oauth/google/callback'
  );
}

function getMsalClient() {
  return new ConfidentialClientApplication({
    auth: {
      clientId: process.env.MICROSOFT_CLIENT_ID,
      clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
      authority: `https://login.microsoftonline.com/${process.env.MICROSOFT_TENANT_ID || 'common'}`,
    },
  });
}

// LinkedIn (OpenID Connect / OAuth 2.0). Ein Messaging-/Invite-Versand ist über
// die offizielle API nicht möglich – die Verbindung dient Profil/Identität.
const LINKEDIN_AUTH_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const LINKEDIN_TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const LINKEDIN_USERINFO_URL = 'https://api.linkedin.com/v2/userinfo';
const LINKEDIN_SCOPES = ['openid', 'profile', 'email'];

function linkedinConfig() {
  return {
    clientId: process.env.LINKEDIN_CLIENT_ID || '',
    clientSecret: process.env.LINKEDIN_CLIENT_SECRET || '',
    redirectUri: process.env.LINKEDIN_REDIRECT_URI || 'http://localhost:3004/api/oauth/linkedin/callback',
    frontend: process.env.FRONTEND_URL || 'http://localhost:3000',
  };
}

function providerConfigured() {
  return {
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    microsoft: Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET),
    linkedin: Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET),
  };
}

// GET /api/oauth/status
router.get('/status', async (req, res) => {
  try {
    // Die OAuth-Routen sind öffentlich; userId kommt als Query (wie beim Connect).
    const userId = req.user?.id || req.query.userId;
    const configured = providerConfigured();
    if (!userId) {
      return res.json({ google: false, microsoft: false, linkedin: false, configured });
    }

    const tokens = await prisma.oAuthToken.findMany({
      where: { userId },
      select: { provider: true },
    });

    const connected = tokens.map((t) => t.provider);
    res.json({
      google: connected.includes('google'),
      microsoft: connected.includes('microsoft'),
      linkedin: connected.includes('linkedin'),
      configured,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/oauth/google/connect
router.get('/google/connect', (req, res) => {
  try {
    const userId = req.user?.id || req.query.userId || '';
    const oauth2Client = getGoogleOAuth2Client();
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/calendar',
      ],
      state: userId,
    });
    res.redirect(url);
  } catch (err) {
    res.status(500).json({ error: 'Google OAuth not configured: ' + err.message });
  }
});

// GET /api/oauth/google/callback
router.get('/google/callback', async (req, res) => {
  try {
    const { code, state: userId } = req.query;
    const oauth2Client = getGoogleOAuth2Client();
    const { tokens } = await oauth2Client.getToken(code);

    await prisma.oAuthToken.upsert({
      where: { userId_provider: { userId, provider: 'google' } },
      update: {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || undefined,
        expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        scope: tokens.scope,
      },
      create: {
        userId,
        provider: 'google',
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || null,
        expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        scope: tokens.scope,
      },
    });

    res.redirect('http://localhost:3000/settings?connected=google');
  } catch (err) {
    res.redirect(`http://localhost:3000/settings?error=google_failed`);
  }
});

// GET /api/oauth/microsoft/connect
router.get('/microsoft/connect', async (req, res) => {
  try {
    const msalClient = getMsalClient();
    const authUrl = await msalClient.getAuthCodeUrl({
      scopes: ['Mail.Read', 'Calendars.ReadWrite'],
      redirectUri: process.env.MICROSOFT_REDIRECT_URI || 'http://localhost:3001/api/oauth/microsoft/callback',
      state: req.user?.id || '',
    });
    res.redirect(authUrl);
  } catch (err) {
    res.status(500).json({ error: 'Microsoft OAuth not configured: ' + err.message });
  }
});

// GET /api/oauth/microsoft/callback
router.get('/microsoft/callback', async (req, res) => {
  try {
    const { code, state: userId } = req.query;
    const msalClient = getMsalClient();
    const result = await msalClient.acquireTokenByCode({
      code,
      scopes: ['Mail.Read', 'Calendars.ReadWrite'],
      redirectUri: process.env.MICROSOFT_REDIRECT_URI || 'http://localhost:3001/api/oauth/microsoft/callback',
    });

    const expiresAt = result.expiresOn ? new Date(result.expiresOn) : null;

    await prisma.oAuthToken.upsert({
      where: { userId_provider: { userId, provider: 'microsoft' } },
      update: {
        accessToken: result.accessToken,
        expiresAt,
        scope: result.scopes?.join(' '),
      },
      create: {
        userId,
        provider: 'microsoft',
        accessToken: result.accessToken,
        expiresAt,
        scope: result.scopes?.join(' '),
      },
    });

    res.redirect('http://localhost:3000/settings?connected=microsoft');
  } catch (err) {
    res.redirect(`http://localhost:3000/settings?error=microsoft_failed`);
  }
});

// GET /api/oauth/linkedin/connect
router.get('/linkedin/connect', (req, res) => {
  try {
    const cfg = linkedinConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      return res.status(500).json({ error: 'LinkedIn OAuth nicht konfiguriert (LINKEDIN_CLIENT_ID/SECRET fehlen)' });
    }
    const userId = req.user?.id || req.query.userId || '';
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      state: userId,
      scope: LINKEDIN_SCOPES.join(' '),
    });
    res.redirect(`${LINKEDIN_AUTH_URL}?${params.toString()}`);
  } catch (err) {
    res.status(500).json({ error: 'LinkedIn OAuth not configured: ' + err.message });
  }
});

// GET /api/oauth/linkedin/callback
router.get('/linkedin/callback', async (req, res) => {
  const cfg = linkedinConfig();
  try {
    const { code, state: userId } = req.query;
    if (!code || !userId) throw new Error('Fehlender Code oder State');

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: cfg.redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    });
    const tokenRes = await fetch(LINKEDIN_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const token = await tokenRes.json();
    if (!tokenRes.ok || !token.access_token) {
      throw new Error(token.error_description || token.error || 'Token-Austausch fehlgeschlagen');
    }

    // Profil (OpenID userinfo) – nur zur Bestätigung, nicht zwingend gespeichert.
    let scope = token.scope || LINKEDIN_SCOPES.join(' ');
    try {
      const infoRes = await fetch(LINKEDIN_USERINFO_URL, {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      if (infoRes.ok) {
        const info = await infoRes.json();
        if (info?.name) scope = `${scope} | ${info.name}`.slice(0, 500);
      }
    } catch {
      // Profilabruf optional
    }

    const expiresAt = token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null;
    await prisma.oAuthToken.upsert({
      where: { userId_provider: { userId, provider: 'linkedin' } },
      update: {
        accessToken: token.access_token,
        refreshToken: token.refresh_token || undefined,
        expiresAt,
        scope,
      },
      create: {
        userId,
        provider: 'linkedin',
        accessToken: token.access_token,
        refreshToken: token.refresh_token || null,
        expiresAt,
        scope,
      },
    });

    res.redirect(`${cfg.frontend}/settings?connected=linkedin`);
  } catch (err) {
    res.redirect(`${cfg.frontend}/settings?error=linkedin_failed`);
  }
});

// DELETE /api/oauth/:provider/disconnect
router.delete('/:provider/disconnect', async (req, res) => {
  try {
    const userId = req.user?.id;
    await prisma.oAuthToken.deleteMany({
      where: { userId, provider: req.params.provider },
    });
    res.json({ message: `${req.params.provider} disconnected` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
