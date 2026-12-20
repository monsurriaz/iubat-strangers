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

const customOut = process.argv[2];
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const outFile = customOut
  ? path.resolve(process.cwd(), customOut)
  : path.join(repoRoot, 'dumps', `iubat-strangers-${timestamp}.sql`);

fs.mkdirSync(path.dirname(outFile), { recursive: true });

const args = [
  '--no-owner',
  '--no-acl',
  '--clean',
  '--if-exists',
  '--format=plain',
  `--file=${outFile}`,
  effectiveUrl,
];

const result = spawnSync('pg_dump', args, { stdio: 'inherit' });

if (result.error) {
  if (result.error.code === 'ENOENT') {
    console.error(
      'Error: pg_dump not found on PATH. Install PostgreSQL 16 client tools or run pg_dump inside the postgres container.',
    );
  } else {
    console.error(`Error running pg_dump: ${result.error.message}`);
  }
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Database dump written to ${path.relative(repoRoot, outFile) || outFile}`);
