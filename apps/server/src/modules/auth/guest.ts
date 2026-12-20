import crypto from 'node:crypto';
import type pg from 'pg';
import {
  BACKUP_CODE_ALPHABET,
  BACKUP_CODE_GROUP_SIZE,
  BACKUP_CODE_LENGTH,
} from '@iubat-strangers/shared';

export interface StoredUser {
  id: string;
  status: string;
  isVerified: boolean;
}

export interface UserStore {
  createGuest(keyHash: string): Promise<{ id: string }>;
  findByKeyHash(keyHash: string): Promise<StoredUser | null>;
  findById(id: string): Promise<StoredUser | null>;
  touchLastSeen(id: string): Promise<void>;
}

const ALPHABET_SET = new Set(BACKUP_CODE_ALPHABET.split(''));

/**
 * Generates a 24-character unambiguous backup code formatted as
 * XXXX-XXXX-XXXX-XXXX-XXXX-XXXX using a CSPRNG.
 */
export function generateBackupCode(): string {
  const chars: string[] = [];
  for (let i = 0; i < BACKUP_CODE_LENGTH; i++) {
    const idx = crypto.randomInt(0, BACKUP_CODE_ALPHABET.length);
    chars.push(BACKUP_CODE_ALPHABET[idx] ?? '2');
  }
  const groups: string[] = [];
  for (let i = 0; i < BACKUP_CODE_LENGTH; i += BACKUP_CODE_GROUP_SIZE) {
    groups.push(chars.slice(i, i + BACKUP_CODE_GROUP_SIZE).join(''));
  }
  return groups.join('-');
}

export function normalizeBackupCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

export function isValidBackupCode(raw: string): boolean {
  const normalized = normalizeBackupCode(raw);
  if (normalized.length !== BACKUP_CODE_LENGTH) return false;
  for (const ch of normalized) {
    if (!ALPHABET_SET.has(ch)) return false;
  }
  return true;
}

export function hashBackupCode(raw: string): string {
  const normalized = normalizeBackupCode(raw);
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function hashIp(ip: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(ip, 'utf8').digest('hex');
}

export function createPgUserStore(db: pg.Pool): UserStore {
  return {
    async createGuest(keyHash: string) {
      const result = await db.query<{ id: string }>(
        `INSERT INTO users (key_hash, is_verified, status, last_seen_at)
         VALUES ($1, false, 'active', now())
         RETURNING id`,
        [keyHash],
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to insert guest user');
      }
      return { id: row.id };
    },

    async findByKeyHash(keyHash: string) {
      const result = await db.query<{
        id: string;
        status: string;
        is_verified: boolean;
      }>(
        `SELECT id, status, is_verified
         FROM users
         WHERE key_hash = $1
         LIMIT 1`,
        [keyHash],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        status: row.status,
        isVerified: row.is_verified,
      };
    },

    async findById(id: string) {
      const result = await db.query<{
        id: string;
        status: string;
        is_verified: boolean;
      }>(
        `SELECT id, status, is_verified
         FROM users
         WHERE id = $1
         LIMIT 1`,
        [id],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        status: row.status,
        isVerified: row.is_verified,
      };
    },

    async touchLastSeen(id: string) {
      await db.query(`UPDATE users SET last_seen_at = now() WHERE id = $1`, [id]);
    },
  };
}
