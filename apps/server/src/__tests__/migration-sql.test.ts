import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.resolve(testDir, '../../migrations/1700000000001_initial_schema.sql');

const REQUIRED_TABLES = [
  'users',
  'otp_codes',
  'friendships',
  'messages',
  'friend_reads',
  'blocks',
  'reports',
  'bans',
  'banned_words',
  'admins',
  'admin_audit_log',
  'feedback',
  'metrics_hourly',
  'metrics_kv',
];

describe('initial SQL migration', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  it('includes up and down migration markers and all required tables', () => {
    expect(sql).toContain('-- Up Migration');
    expect(sql).toContain('-- Down Migration');
    for (const table of REQUIRED_TABLES) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE ${table}\\s*\\(`));
      expect(sql).toContain(`DROP TABLE IF EXISTS ${table};`);
    }
  });

  it('includes admins.password_hash and required totp_secret per spec 25.2', () => {
    const adminsBlock = sql.match(/CREATE TABLE admins\s*\(([\s\S]*?)\);/)?.[1] ?? '';
    expect(adminsBlock).toMatch(/password_hash\s+text\s+NOT NULL/);
    expect(adminsBlock).toMatch(/totp_secret\s+text\s+NOT NULL/);
  });

  it('includes ordered friendships constraint and messages index', () => {
    expect(sql).toContain('CHECK (user_a < user_b)');
    expect(sql).toContain(
      'CREATE INDEX messages_friendship_id_idx ON messages (friendship_id, id DESC);',
    );
  });

  it('uses plain PostgreSQL 16 without extensions or provider-specific syntax', () => {
    expect(sql).not.toMatch(/CREATE EXTENSION/i);
    expect(sql).not.toMatch(/\b(heroku|supabase|neon|aws|rds|render|railway|fly\.io)\b/i);
  });
});
