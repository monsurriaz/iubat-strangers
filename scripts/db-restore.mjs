import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

function loadEnvFile(envFilePath) {
  if (!fs.existsSync(envFilePath)) return;
  const content = fs.readFileSync(envFilePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(repoRoot, '.env'));

const dumpArg = process.argv[2];
if (!dumpArg) {
  console.error('Usage: npm run db:restore -- <path-to-dump.sql>');
  process.exit(1);
}

const dumpFile = path.resolve(process.cwd(), dumpArg);
if (!fs.existsSync(dumpFile)) {
  console.error(`Error: Dump file not found: ${dumpFile}`);
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('Error: DATABASE_URL is not set. Export it or define it in .env.');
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

const args = ['--set', 'ON_ERROR_STOP=1', '--single-transaction', '--file', dumpFile, effectiveUrl];

const result = spawnSync('psql', args, { stdio: 'inherit' });

if (result.error) {
  if (result.error.code === 'ENOENT') {
    console.error(
      'Error: psql not found on PATH. Install PostgreSQL 16 client tools or run psql inside the postgres container.',
    );
  } else {
    console.error(`Error running psql: ${result.error.message}`);
  }
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Database restored from ${path.relative(repoRoot, dumpFile) || dumpFile}`);
