import crypto from 'node:crypto';
import type pg from 'pg';
import type { EvidenceSource, ReportStatus, WordLang, WordSeverity } from '@iubat-strangers/shared';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASSWORD_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz!@#$%^&*';

export interface AdminRecord {
  id: string;
  emailHash: string;
  passwordHash: string;
  totpSecretEncrypted: string;
}

export interface AdminSessionClaims {
  sub: string;
  typ: 'admin';
  aud: 'admin';
  iat: number;
  exp: number;
}

export interface AdminReportRow {
  id: string;
  reporterId: string;
  reportedId: string;
  context: string;
  reason: string;
  note: string | null;
  evidence: unknown;
  evidenceSource: EvidenceSource | null;
  status: ReportStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AdminUserLookup {
  id: string;
  status: string;
  strikes: number;
  cooldownUntil: string | null;
  createdAt: string;
  bans: Array<{
    id: string;
    reason: string | null;
    until: string | null;
    createdAt: string;
    revokedAt: string | null;
  }>;
}

export interface AdminBannedWordRow {
  id: number;
  word: string;
  lang: WordLang;
  severity: WordSeverity;
}

export interface AdminAuditRow {
  id: string;
  adminId: string;
  action: string;
  target: string | null;
  meta: unknown;
  ipHash: string | null;
  createdAt: string;
}

export interface AdminStore {
  upsertAdmin(
    emailHash: string,
    passwordHash: string,
    totpSecretEncrypted: string,
  ): Promise<string>;
  findAdminByEmailHash(emailHash: string): Promise<AdminRecord | null>;
  touchAdminLogin(adminId: string): Promise<void>;
  writeAudit(
    adminId: string,
    action: string,
    target: string | null,
    meta: Record<string, unknown> | null,
    ipHash: string | null,
  ): Promise<void>;
  listReports(status?: ReportStatus): Promise<AdminReportRow[]>;
  updateReportStatus(
    reportId: string,
    status: 'actioned' | 'dismissed',
    adminId: string,
  ): Promise<boolean>;
  lookupUser(userId: string): Promise<AdminUserLookup | null>;
  banUser(
    userId: string,
    reason: string | null,
    untilIso: string | null,
    adminId: string,
  ): Promise<{ banId: string } | null>;
  revokeBan(banId: string): Promise<{ userId: string } | null>;
  listBannedWords(): Promise<AdminBannedWordRow[]>;
  addBannedWord(word: string, lang: WordLang, severity: WordSeverity): Promise<AdminBannedWordRow>;
  deleteBannedWord(id: number): Promise<boolean>;
  listAuditLogs(limit?: number): Promise<AdminAuditRow[]>;
}

export function hashAdminEmail(email: string, pepper: string): string {
  return crypto
    .createHmac('sha256', pepper)
    .update(email.trim().toLowerCase(), 'utf8')
    .digest('hex');
}

export function generateAdminPassword(length = 20): string {
  const chars: string[] = [];
  for (let i = 0; i < length; i++) {
    chars.push(PASSWORD_ALPHABET[crypto.randomInt(0, PASSWORD_ALPHABET.length)] ?? 'A');
  }
  return chars.join('');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) {
    return false;
  }
  const salt = parts[1];
  const expected = Buffer.from(parts[2], 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? '';
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? '';
  }
  return out;
}

function decodeBase32(base32: string): Buffer {
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecretBase32(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function computeTotpCode(secretBase32: string, counter: number): string {
  const key = decodeBase32(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const codeInt =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(codeInt % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  nowMs = Date.now(),
  windowSteps = 1,
): boolean {
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) return false;

  const step = Math.floor(nowMs / 30_000);
  const targetBuf = Buffer.from(trimmed, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = computeTotpCode(secretBase32, step + delta);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(targetBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secretBase32: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${email.trim().toLowerCase()}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

function deriveAesKey(encryptionKey: string): Buffer {
  return crypto.createHash('sha256').update(encryptionKey, 'utf8').digest();
}

export function encryptTotpSecret(secretBase32: string, encryptionKey: string): string {
  const key = deriveAesKey(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc$${iv.toString('hex')}$${tag.toString('hex')}$${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(stored: string, encryptionKey: string): string | null {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'enc' || !parts[1] || !parts[2] || !parts[3]) {
    return null;
  }
  try {
    const key = deriveAesKey(encryptionKey);
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const data = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

const JWT_HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString(
  'base64url',
);

export function signAdminToken(
  adminId: string,
  secret: string,
  ttlHours: number,
  nowMs = Date.now(),
): string {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.floor(ttlHours * 3600);
  const payload: AdminSessionClaims = {
    sub: adminId,
    typ: 'admin',
    aud: 'admin',
    iat,
    exp,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${JWT_HEADER}.${encodedPayload}`;
  const sig = crypto.createHmac('sha256', secret).update(signingInput, 'utf8').digest('base64url');
  return `${signingInput}.${sig}`;
}

export function verifyAdminToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): AdminSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: unknown;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (
    typeof header !== 'object' ||
    header === null ||
    (header as { alg?: unknown }).alg !== 'HS256'
  ) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`, 'utf8')
    .digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;
  const claims = payload as Partial<AdminSessionClaims>;
  if (
    claims.typ !== 'admin' ||
    claims.aud !== 'admin' ||
    typeof claims.sub !== 'string' ||
    claims.sub.length === 0 ||
    typeof claims.iat !== 'number' ||
    typeof claims.exp !== 'number'
  ) {
    return null;
  }
  if (claims.exp <= Math.floor(nowMs / 1000)) return null;

  return {
    sub: claims.sub,
    typ: 'admin',
    aud: 'admin',
    iat: claims.iat,
    exp: claims.exp,
  };
}

export function createPgAdminStore(db: pg.Pool): AdminStore {
  return {
    async upsertAdmin(emailHash, passwordHash, totpSecretEncrypted) {
      const res = await db.query<{ id: string }>(
        `INSERT INTO admins (email_hash, password_hash, totp_secret)
         VALUES ($1, $2, $3)
         ON CONFLICT (email_hash)
         DO UPDATE SET password_hash = EXCLUDED.password_hash,
                       totp_secret = EXCLUDED.totp_secret
         RETURNING id`,
        [emailHash, passwordHash, totpSecretEncrypted],
      );
      const id = res.rows[0]?.id;
      if (!id) throw new Error('Failed to upsert admin');
      return id;
    },

    async findAdminByEmailHash(emailHash) {
      const res = await db.query<{
        id: string;
        email_hash: string;
        password_hash: string;
        totp_secret: string;
      }>(
        `SELECT id, email_hash, password_hash, totp_secret
         FROM admins
         WHERE email_hash = $1
         LIMIT 1`,
        [emailHash],
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        emailHash: row.email_hash,
        passwordHash: row.password_hash,
        totpSecretEncrypted: row.totp_secret,
      };
    },

    async touchAdminLogin(adminId) {
      await db.query(`UPDATE admins SET last_login_at = now() WHERE id = $1`, [adminId]);
    },

    async writeAudit(adminId, action, target, meta, ipHash) {
      await db.query(
        `INSERT INTO admin_audit_log (admin_id, action, target, meta, ip_hash)
         VALUES ($1, $2, $3, $4::jsonb, $5)`,
        [adminId, action, target, meta ? JSON.stringify(meta) : null, ipHash],
      );
    },

    async listReports(status) {
      const res = await db.query<{
        id: string;
        reporter_id: string;
        reported_id: string;
        context: string;
        reason: string;
        note: string | null;
        evidence: unknown;
        evidence_source: EvidenceSource | null;
        status: ReportStatus;
        reviewed_by: string | null;
        reviewed_at: string | null;
        created_at: string;
      }>(
        status
          ? `SELECT id::text, reporter_id, reported_id, context, reason, note, evidence, evidence_source, status, reviewed_by, reviewed_at::text, created_at::text
             FROM reports WHERE status = $1 ORDER BY created_at DESC LIMIT 100`
          : `SELECT id::text, reporter_id, reported_id, context, reason, note, evidence, evidence_source, status, reviewed_by, reviewed_at::text, created_at::text
             FROM reports ORDER BY created_at DESC LIMIT 100`,
        status ? [status] : [],
      );
      return res.rows.map((r) => ({
        id: r.id,
        reporterId: r.reporter_id,
        reportedId: r.reported_id,
        context: r.context,
        reason: r.reason,
        note: r.note,
        evidence: r.evidence,
        evidenceSource: r.evidence_source,
        status: r.status,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        createdAt: r.created_at,
      }));
    },

    async updateReportStatus(reportId, status, adminId) {
      const res = await db.query(
        `UPDATE reports
         SET status = $1, reviewed_by = $2, reviewed_at = now()
         WHERE id = $3`,
        [status, adminId, reportId],
      );
      return (res.rowCount ?? 0) > 0;
    },

    async lookupUser(userId) {
      const userRes = await db.query<{
        id: string;
        status: string;
        strikes: number;
        cooldown_until: string | null;
        created_at: string;
      }>(
        `SELECT id, status, strikes, cooldown_until::text, created_at::text
         FROM users WHERE id = $1 LIMIT 1`,
        [userId],
      );
      const user = userRes.rows[0];
      if (!user) return null;

      const bansRes = await db.query<{
        id: string;
        reason: string | null;
        until: string | null;
        created_at: string;
        revoked_at: string | null;
      }>(
        `SELECT id::text, reason, until::text, created_at::text, revoked_at::text
         FROM bans WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [userId],
      );

      return {
        id: user.id,
        status: user.status,
        strikes: user.strikes,
        cooldownUntil: user.cooldown_until,
        createdAt: user.created_at,
        bans: bansRes.rows.map((b) => ({
          id: b.id,
          reason: b.reason,
          until: b.until,
          createdAt: b.created_at,
          revokedAt: b.revoked_at,
        })),
      };
    },

    async banUser(userId, reason, untilIso, adminId) {
      const exists = await db.query(`SELECT 1 FROM users WHERE id = $1`, [userId]);
      if (exists.rows.length === 0) return null;

      const banRes = await db.query<{ id: string }>(
        `INSERT INTO bans (user_id, reason, until, created_by)
         VALUES ($1, $2, $3::timestamptz, $4)
         RETURNING id::text`,
        [userId, reason, untilIso, adminId],
      );
      await db.query(`UPDATE users SET status = 'banned' WHERE id = $1`, [userId]);
      return { banId: banRes.rows[0]?.id ?? '0' };
    },

    async revokeBan(banId) {
      const res = await db.query<{ user_id: string }>(
        `UPDATE bans SET revoked_at = now()
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING user_id`,
        [banId],
      );
      const userId = res.rows[0]?.user_id;
      if (!userId) return null;

      const remaining = await db.query(
        `SELECT 1 FROM bans
         WHERE user_id = $1 AND revoked_at IS NULL AND (until IS NULL OR until > now())
         LIMIT 1`,
        [userId],
      );
      if (remaining.rows.length === 0) {
        await db.query(`UPDATE users SET status = 'active' WHERE id = $1 AND status = 'banned'`, [
          userId,
        ]);
      }
      return { userId };
    },

    async listBannedWords() {
      const res = await db.query<{
        id: number;
        word: string;
        lang: WordLang;
        severity: WordSeverity;
      }>(`SELECT id, word, lang, severity FROM banned_words ORDER BY id ASC`);
      return res.rows;
    },

    async addBannedWord(word, lang, severity) {
      const res = await db.query<{
        id: number;
        word: string;
        lang: WordLang;
        severity: WordSeverity;
      }>(
        `INSERT INTO banned_words (word, lang, severity)
         VALUES ($1, $2, $3)
         ON CONFLICT (word) DO UPDATE SET lang = EXCLUDED.lang, severity = EXCLUDED.severity
         RETURNING id, word, lang, severity`,
        [word.trim().toLowerCase(), lang, severity],
      );
      const row = res.rows[0];
      if (!row) throw new Error('Failed to add banned word');
      return row;
    },

    async deleteBannedWord(id) {
      const res = await db.query(`DELETE FROM banned_words WHERE id = $1`, [id]);
      return (res.rowCount ?? 0) > 0;
    },

    async listAuditLogs(limit = 100) {
      const res = await db.query<{
        id: string;
        admin_id: string;
        action: string;
        target: string | null;
        meta: unknown;
        ip_hash: string | null;
        created_at: string;
      }>(
        `SELECT id::text, admin_id, action, target, meta, ip_hash, created_at::text
         FROM admin_audit_log
         ORDER BY created_at DESC
         LIMIT $1`,
        [limit],
      );
      return res.rows.map((r) => ({
        id: r.id,
        adminId: r.admin_id,
        action: r.action,
        target: r.target,
        meta: r.meta,
        ipHash: r.ip_hash,
        createdAt: r.created_at,
      }));
    },
  };
}
