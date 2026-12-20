import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_CODE_REGEX } from '@iubat-strangers/shared';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import {
  generateBackupCode,
  hashBackupCode,
  isValidBackupCode,
  normalizeBackupCode,
  type StoredUser,
  type UserStore,
} from '../modules/auth/guest.js';

function createInMemoryUserStore() {
  const byId = new Map<string, StoredUser & { keyHash: string }>();
  const byKeyHash = new Map<string, StoredUser & { keyHash: string }>();

  const store: UserStore = {
    async createGuest(keyHash: string) {
      const id = crypto.randomUUID();
      const record = { id, keyHash, status: 'active', isVerified: false };
      byId.set(id, record);
      byKeyHash.set(keyHash, record);
      return { id };
    },
    async findByKeyHash(keyHash: string) {
      const found = byKeyHash.get(keyHash);
      if (!found) return null;
      return { id: found.id, status: found.status, isVerified: found.isVerified };
    },
    async findById(id: string) {
      const found = byId.get(id);
      if (!found) return null;
      return { id: found.id, status: found.status, isVerified: found.isVerified };
    },
    async touchLastSeen() {
      // No-op in memory
    },
  };

  return { store, byId, byKeyHash };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('guest identity and backup code helpers', () => {
  it('generates valid unambiguous backup codes matching XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateBackupCode();
      expect(code).toMatch(BACKUP_CODE_REGEX);
      expect(code).not.toMatch(/[01OIL]/);
      expect(isValidBackupCode(code)).toBe(true);
      expect(isValidBackupCode(code.toLowerCase())).toBe(true);
      expect(isValidBackupCode(code.replaceAll('-', ''))).toBe(true);
    }

    expect(isValidBackupCode('0000-0000-0000-0000-0000-0000')).toBe(false);
    expect(isValidBackupCode('short')).toBe(false);
  });
});

describe('auth REST API (Phase 2, guest only)', () => {
  it('creates guest, stores only sha256 hash, restores from another browser, and checks /me', async () => {
    const { store, byId } = createInMemoryUserStore();
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      JWT_SECRET: 'test-secret-for-auth-routes',
      SERVER_PEPPER: 'test-pepper-for-auth-routes',
      FEATURE_EMAIL_VERIFICATION: 'false',
    });
    const app = createApp({ config: cfg, checkDb: async () => true, userStore: store });

    const createRes = await request(app).post('/auth/guest');
    expect(createRes.status).toBe(201);
    const { userId, sessionToken, backupCode } = createRes.body as {
      userId: string;
      sessionToken: string;
      backupCode: string;
    };

    expect(userId).toBeTruthy();
    expect(sessionToken).toBeTruthy();
    expect(backupCode).toMatch(BACKUP_CODE_REGEX);

    // Only sha256 hash is stored; plaintext backup code is never stored
    const stored = byId.get(userId);
    expect(stored).toBeDefined();
    expect(stored?.keyHash).toBe(hashBackupCode(backupCode));
    expect(stored?.keyHash).not.toBe(backupCode);
    expect(stored?.keyHash).not.toContain(normalizeBackupCode(backupCode));

    // Restore from another browser (with lowercase + spaces to test normalization)
    const restoreRes = await request(app)
      .post('/auth/restore')
      .send({ code: backupCode.toLowerCase() });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.userId).toBe(userId);
    expect(typeof restoreRes.body.sessionToken).toBe('string');

    // /me works with restored token and keeps isVerified false while flag is off
    const meRes = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${restoreRes.body.sessionToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body).toEqual({ userId, isVerified: false });

    // /me rejects missing or invalid token
    const unauthRes = await request(app).get('/me');
    expect(unauthRes.status).toBe(401);
    const badTokenRes = await request(app).get('/me').set('Authorization', 'Bearer bad.token.here');
    expect(badTokenRes.status).toBe(401);

    // Invalid code returns generic 401
    const wrongRes = await request(app)
      .post('/auth/restore')
      .send({ code: '2222-2222-2222-2222-2222-2222' });
    expect(wrongRes.status).toBe(401);
    expect(wrongRes.body).toEqual({ error: 'Invalid backup code.' });
  });

  it('rate limits restore attempts per IP and resets after the window', async () => {
    let fakeNow = 1_700_000_000_000;
    const { store } = createInMemoryUserStore();
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      JWT_SECRET: 'test-secret-for-rate-limit',
      SERVER_PEPPER: 'test-pepper-for-rate-limit',
      RESTORE_RATE_LIMIT_MAX: '10',
      RESTORE_RATE_LIMIT_WINDOW_MS: '3600000',
    });
    const app = createApp({
      config: cfg,
      checkDb: async () => true,
      userStore: store,
      now: () => fakeNow,
    });

    for (let i = 0; i < 10; i++) {
      const res = await request(app)
        .post('/auth/restore')
        .set('X-Forwarded-For', '203.0.113.10')
        .send({ code: '2222-2222-2222-2222-2222-2222' });
      expect(res.status).toBe(401);
    }

    const blockedRes = await request(app)
      .post('/auth/restore')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ code: '2222-2222-2222-2222-2222-2222' });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers['retry-after']).toBeDefined();

    // Another IP is unaffected
    const otherIpRes = await request(app)
      .post('/auth/restore')
      .set('X-Forwarded-For', '203.0.113.11')
      .send({ code: '2222-2222-2222-2222-2222-2222' });
    expect(otherIpRes.status).toBe(401);

    // After window passes, original IP is allowed again
    fakeNow += 3_600_001;
    const afterWindowRes = await request(app)
      .post('/auth/restore')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ code: '2222-2222-2222-2222-2222-2222' });
    expect(afterWindowRes.status).toBe(401);
  });

  it('never logs backup codes, session tokens, or raw client IPs', async () => {
    const capturedLogs: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      capturedLogs.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      capturedLogs.push(String(chunk));
      return true;
    });

    const { store } = createInMemoryUserStore();
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      JWT_SECRET: 'test-secret-for-log-grep',
      SERVER_PEPPER: 'test-pepper-for-log-grep',
    });
    const app = createApp({ config: cfg, checkDb: async () => true, userStore: store });

    const fakeIp = '198.51.100.42';
    const createRes = await request(app).post('/auth/guest').set('X-Forwarded-For', fakeIp);
    const { backupCode, sessionToken } = createRes.body as {
      backupCode: string;
      sessionToken: string;
    };

    const restoreRes = await request(app)
      .post('/auth/restore')
      .set('X-Forwarded-For', fakeIp)
      .send({ code: backupCode });

    const wrongCode = '2345-6789-ABCD-EFGH-JKLM-NPQR';
    await request(app)
      .post('/auth/restore')
      .set('X-Forwarded-For', fakeIp)
      .send({ code: wrongCode });

    const allLogs = capturedLogs.join('\n');
    expect(allLogs.length).toBeGreaterThan(0);
    expect(allLogs).not.toContain(backupCode);
    expect(allLogs).not.toContain(normalizeBackupCode(backupCode));
    expect(allLogs).not.toContain(wrongCode);
    expect(allLogs).not.toContain(sessionToken);
    expect(allLogs).not.toContain(String(restoreRes.body.sessionToken));
    expect(allLogs).not.toContain(fakeIp);
  });

  it('does not expose OTP/email endpoints while FEATURE_EMAIL_VERIFICATION is off', async () => {
    const { store } = createInMemoryUserStore();
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      FEATURE_EMAIL_VERIFICATION: 'false',
    });
    const app = createApp({ config: cfg, checkDb: async () => true, userStore: store });

    const reqOtp = await request(app)
      .post('/auth/otp/request')
      .send({ email: '12345678@iubat.edu' });
    expect(reqOtp.status).toBe(404);

    const verifyOtp = await request(app)
      .post('/auth/otp/verify')
      .send({ email: '12345678@iubat.edu', code: '123456' });
    expect(verifyOtp.status).toBe(404);
  });
});
