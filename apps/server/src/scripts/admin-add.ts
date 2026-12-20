import QRCode from 'qrcode';
import { config } from '../config.js';
import { closePool, pool } from '../db/pool.js';
import {
  buildOtpAuthUri,
  createPgAdminStore,
  encryptTotpSecret,
  generateAdminPassword,
  generateTotpSecretBase32,
  hashAdminEmail,
  hashPassword,
} from '../modules/auth/admin.js';

async function main() {
  const rawEmail = process.argv[2]?.trim();
  if (!rawEmail || !rawEmail.includes('@')) {
    console.error('Usage: npm run admin:add -- you@example.com');
    process.exit(1);
  }

  const email = rawEmail.toLowerCase();
  const isAllowlisted = config.adminEmails.includes(email);

  const password = generateAdminPassword();
  const passwordHash = hashPassword(password);
  const totpSecret = generateTotpSecretBase32();
  const totpSecretEncrypted = encryptTotpSecret(totpSecret, config.adminTotpEncryptionKey);
  const emailHash = hashAdminEmail(email, config.serverPepper);

  const adminStore = createPgAdminStore(pool);
  const adminId = await adminStore.upsertAdmin(emailHash, passwordHash, totpSecretEncrypted);
  const otpauthUri = buildOtpAuthUri(email, totpSecret, config.appName);
  const qrAscii = await QRCode.toString(otpauthUri, { type: 'terminal', small: true });

  console.log('');
  console.log('Admin account created/updated (credentials printed ONCE — save them now):');
  console.log(`  Admin ID : ${adminId}`);
  console.log(`  Email    : ${email}`);
  console.log(`  Password : ${password}`);
  console.log(`  TOTP Key : ${totpSecret}`);
  console.log('');
  console.log(
    'Scan this QR code in your authenticator app (Google Authenticator / 1Password / Authy):',
  );
  console.log(qrAscii);

  if (!isAllowlisted) {
    console.warn(
      `WARNING: "${email}" is not currently in ADMIN_EMAILS (.env). Add it to ADMIN_EMAILS before logging in.`,
    );
  }

  await closePool(pool);
}

main().catch(async (err) => {
  console.error('admin:add failed:', err instanceof Error ? err.message : String(err));
  await closePool(pool).catch(() => {});
  process.exit(1);
});
