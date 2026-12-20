import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(serverDir, '../..');

const envPath = path.join(repoRoot, '.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const direction = process.argv[2] === 'down' ? 'down' : 'up';
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error('Error: DATABASE_URL is not set.');
  process.exit(1);
}

const sslEnabled = String(process.env.DATABASE_SSL ?? '').toLowerCase() === 'true';
const effectiveUrl = (() => {
  if (!sslEnabled) return databaseUrl;
  try {
    const parsed = new URL(databaseUrl);
    if (!parsed.searchParams.has('sslmode')) {
      parsed.searchParams.set('sslmode', 'require');
    }
    return parsed.toString();
  } catch {
    return databaseUrl;
  }
})();

const migrationsDir = path.join(serverDir, 'migrations');
const env = {
  ...process.env,
  DATABASE_URL: effectiveUrl,
  ...(sslEnabled ? { NODE_TLS_REJECT_UNAUTHORIZED: '0' } : {}),
};

const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  [
    'node-pg-migrate',
    direction,
    '--migrations-dir',
    migrationsDir,
    '--database-url-var',
    'DATABASE_URL',
    '--check-order',
    'true',
  ],
  {
    cwd: serverDir,
    env,
    stdio: 'inherit',
  },
);

if (result.error) {
  console.error(`Migration failed to start: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
