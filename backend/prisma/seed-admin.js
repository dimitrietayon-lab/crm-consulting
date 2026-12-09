/**
 * Creates or updates the initial admin user from environment variables.
 * Run after migrations: node prisma/seed-admin.js
 * Required env vars: ADMIN_EMAIL, ADMIN_PASSWORD
 * Optional: ADMIN_NAME (default: "Administrator")
 */
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || 'Administrator';

  if (!email || !password) {
    console.log('[seed-admin] ADMIN_EMAIL / ADMIN_PASSWORD not set – skipping.');
    return;
  }

  const hash = await bcrypt.hash(password, 10);
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, name, password: hash, role: 'admin' },
    update: { name, password: hash, role: 'admin' },
  });
  console.log(`[seed-admin] Admin ready: ${user.email} (${user.id})`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
