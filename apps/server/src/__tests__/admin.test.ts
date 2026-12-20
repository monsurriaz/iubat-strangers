import http from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type WordLang,
  type WordSeverity,
} from '@iubat-strangers/shared';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import {
  computeTotpCode,
  encryptTotpSecret,
  generateTotpSecretBase32,
  hashAdminEmail,
  hashPassword,
  type AdminAuditRow,
  type AdminBannedWordRow,
  type AdminRecord,
  type AdminReportRow,
  type AdminStore,
} from '../modules/auth/admin.js';
import { signUserToken } from '../modules/auth/session.js';
import { createInMemoryBlockStore } from '../modules/moderation/blocks.js';
import { ProfanityMatcher } from '../modules/moderation/profanity.js';
import { createInMemoryModerationStore } from '../modules/moderation/strikes.js';
import { attachChatSockets } from '../sockets/chat.js';

function createInMemoryAdminStore() {
  const admins = new Map<string, AdminRecord>();
  const reports: AdminReportRow[] = [
    {
      id: '1',
      reporterId: 'u-rep-1',
      reportedId: '11111111-1111-4111-8111-111111111111',
      context: 'stranger',
      reason: 'harassment_or_threats',
      note: 'test note',
      evidence: [
        { id: 'm1', senderId: 'u2', text: 'bad', flagged: true, at: '2026-01-01T00:00:00Z' },
      ],
      evidenceSource: 'server_buffer',
      status: 'open',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];
  const words: AdminBannedWordRow[] = [{ id: 1, word: 'badword', lang: 'en', severity: 2 }];
  const audit: AdminAuditRow[] = [];
  const bans: Array<{
    id: string;
    userId: string;
    reason: string | null;
    until: string | null;
    createdAt: string;
    revokedAt: string | null;
  }> = [];
  const userStatus = new Map<string, string>([['11111111-1111-4111-8111-111111111111', 'active']]);

  let wordSeq = 1;
  let banSeq = 0;
  let auditSeq = 0;

  const store: AdminStore = {
    async upsertAdmin(emailHash, passwordHash, totpSecretEncrypted) {
      const existing = admins.get(emailHash);
      const id = existing?.id ?? 'admin-uuid-1';
      admins.set(emailHash, { id, emailHash, passwordHash, totpSecretEncrypted });
      return id;
    },
    async findAdminByEmailHash(emailHash) {
      return admins.get(emailHash) ?? null;
    },
    async touchAdminLogin() {
      // No-op
    },
    async writeAudit(adminId, action, target, meta, ipHash) {
      auditSeq += 1;
      audit.unshift({
        id: String(auditSeq),
        adminId,
        action,
        target,
        meta,
        ipHash,
        createdAt: new Date().toISOString(),
      });
    },
    async listReports(status) {
      return status ? reports.filter((r) => r.status === status) : reports;
    },
    async updateReportStatus(reportId, status, adminId) {
      const found = reports.find((r) => r.id === reportId);
      if (!found) return false;
      found.status = status;
      found.reviewedBy = adminId;
      found.reviewedAt = new Date().toISOString();
      return true;
    },
    async lookupUser(userId) {
      const st = userStatus.get(userId);
      if (!st) return null;
      return {
        id: userId,
        status: st,
        strikes: 0,
        cooldownUntil: null,
        createdAt: '2026-01-01T00:00:00Z',
        bans: bans.filter((b) => b.userId === userId),
      };
    },
    async banUser(userId, reason, untilIso) {
      if (!userStatus.has(userId)) return null;
      banSeq += 1;
      const banId = String(banSeq);
      bans.push({
        id: banId,
        userId,
        reason,
        until: untilIso,
        createdAt: new Date().toISOString(),
        revokedAt: null,
      });
      userStatus.set(userId, 'banned');
      return { banId };
    },
    async revokeBan(banId) {
      const ban = bans.find((b) => b.id === banId && !b.revokedAt);
      if (!ban) return null;
      ban.revokedAt = new Date().toISOString();
      userStatus.set(ban.userId, 'active');
      return { userId: ban.userId };
    },
    async listBannedWords() {
      return [...words];
    },
    async addBannedWord(word: string, lang: WordLang, severity: WordSeverity) {
      wordSeq += 1;
      const item: AdminBannedWordRow = { id: wordSeq, word, lang, severity };
      words.push(item);
      return item;
    },
    async deleteBannedWord(id) {
      const idx = words.findIndex((w) => w.id === id);
      if (idx === -1) return false;
      words.splice(idx, 1);
      return true;
    },
    async listAuditLogs() {
      return [...audit];
    },
  };

  return { store, audit, userStatus };
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe('Phase 5 admin auth, allowlist, lockout, and moderation controls', () => {
  it('enforces allowlist, generic errors, no signup route, 5-failure lockout, and admin operations', async () => {
    const fakeNow = 1_700_000_000_000;
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      JWT_SECRET: 'test-admin-jwt-secret-123456',
      SERVER_PEPPER: 'test-admin-pepper-123456',
      ADMIN_TOTP_ENCRYPTION_KEY: 'test-admin-totp-key-123456',
      ADMIN_EMAILS: 'admin@example.com',
      ADMIN_LOGIN_MAX_FAILURES: '5',
      ADMIN_LOGIN_LOCKOUT_MINUTES: '15',
    });

    const { store, audit } = createInMemoryAdminStore();
    const matcher = new ProfanityMatcher([{ word: 'badword', lang: 'en', severity: 2 }]);

    const adminEmail = 'admin@example.com';
    const adminPassword = 'LongAdminPassword!2026';
    const totpSecret = generateTotpSecretBase32();
    await store.upsertAdmin(
      hashAdminEmail(adminEmail, cfg.serverPepper),
      hashPassword(adminPassword),
      encryptTotpSecret(totpSecret, cfg.adminTotpEncryptionKey),
    );

    const app = createApp({
      config: cfg,
      checkDb: async () => true,
      adminStore: store,
      profanityMatcher: matcher,
      now: () => fakeNow,
    });

    // No public signup route
    const signupRes = await request(app)
      .post('/admin/signup')
      .send({ email: 'hacker@example.com' });
    expect(signupRes.status).toBe(404);

    // Non-allowlisted email gets generic error
    const validTotp = computeTotpCode(totpSecret, Math.floor(fakeNow / 30_000));
    const nonAllowRes = await request(app)
      .post('/admin/login')
      .set('X-Forwarded-For', '198.51.100.1')
      .send({ email: 'other@example.com', password: adminPassword, totp: validTotp });
    expect(nonAllowRes.status).toBe(401);
    expect(nonAllowRes.body).toEqual({ error: 'Invalid credentials.' });

    // Wrong password and wrong totp return identical generic error
    const wrongPassRes = await request(app)
      .post('/admin/login')
      .set('X-Forwarded-For', '198.51.100.2')
      .send({ email: adminEmail, password: 'wrong-password', totp: validTotp });
    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.body).toEqual({ error: 'Invalid credentials.' });

    const wrongTotpRes = await request(app)
      .post('/admin/login')
      .set('X-Forwarded-For', '198.51.100.3')
      .send({ email: adminEmail, password: adminPassword, totp: '000000' });
    expect(wrongTotpRes.status).toBe(401);
    expect(wrongTotpRes.body).toEqual({ error: 'Invalid credentials.' });

    // 5 failures in 15 min trigger lockout
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/admin/login')
        .set('X-Forwarded-For', '198.51.100.99')
        .send({ email: adminEmail, password: 'wrong', totp: '000000' });
    }
    const lockedRes = await request(app)
      .post('/admin/login')
      .set('X-Forwarded-For', '198.51.100.99')
      .send({ email: adminEmail, password: adminPassword, totp: validTotp });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body).toEqual({ error: 'Invalid credentials.' });

    // Student JWT cannot access admin routes
    const studentToken = signUserToken('student-1', cfg.jwtSecret, 30, fakeNow);
    const forbiddenRes = await request(app)
      .get('/admin/reports')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(forbiddenRes.status).toBe(401);

    // Valid login succeeds
    const loginRes = await request(app)
      .post('/admin/login')
      .set('X-Forwarded-For', '198.51.100.50')
      .send({ email: adminEmail, password: adminPassword, totp: validTotp });
    expect(loginRes.status).toBe(200);
    const adminToken = loginRes.body.adminToken as string;
    expect(typeof adminToken).toBe('string');

    // Reports & ban/unban
    const reportsRes = await request(app)
      .get('/admin/reports')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportsRes.status).toBe(200);
    expect(reportsRes.body.reports).toHaveLength(1);

    const banRes = await request(app)
      .post('/admin/bans')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: '11111111-1111-4111-8111-111111111111', reason: 'abuse' });
    expect(banRes.status).toBe(201);
    const banId = banRes.body.banId as string;

    const unbanRes = await request(app)
      .delete(`/admin/bans/${banId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unbanRes.status).toBe(200);

    // Word list add & immediate matcher reload
    expect(matcher.check('newwordtest').flagged).toBe(false);
    const addWordRes = await request(app)
      .post('/admin/words')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ word: 'newwordtest', lang: 'en', severity: 2 });
    expect(addWordRes.status).toBe(201);
    expect(matcher.check('newwordtest').flagged).toBe(true);

    // Audit log captured actions
    expect(audit.some((a) => a.action === 'admin.login')).toBe(true);
    expect(audit.some((a) => a.action === 'user.ban')).toBe(true);
    expect(audit.some((a) => a.action === 'user.unban')).toBe(true);
    expect(audit.some((a) => a.action === 'words.add')).toBe(true);
  });

  it('prevents banned users from joining the queue', async () => {
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      JWT_SECRET: 'test-ban-queue-secret-123456',
      SERVER_PEPPER: 'test-ban-queue-pepper-123456',
      STRIKE_AUTO_BAN_THRESHOLD: '1',
    });

    const modStore = createInMemoryModerationStore(cfg);
    // Trigger automatic ban on user-banned-1
    await modStore.recordOffensiveStrike('user-banned-1', []);

    const app = createApp({ config: cfg, checkDb: async () => true });
    const httpServer = http.createServer(app);
    const runtime = attachChatSockets({
      httpServer,
      config: cfg,
      blockStore: createInMemoryBlockStore(),
      moderationStore: modStore,
      isAcceptingQueueJoins: () => true,
      verifyTurnstile: async () => true,
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    cleanups.push(async () => {
      await runtime.close();
      await new Promise<void>((r) => httpServer.close(() => r()));
    });

    const token = signUserToken('user-banned-1', cfg.jwtSecret, 30);
    const client: ClientSocket<ServerToClientEvents, ClientToServerEvents> = ioClient(
      `http://127.0.0.1:${port}`,
      { auth: { token }, transports: ['websocket'], reconnection: false },
    );
    cleanups.push(async () => {
      client.disconnect();
    });

    const errPromise = new Promise<{ code: string; message: string }>((resolve) => {
      client.once(SERVER_EVENTS.ERROR, resolve);
    });
    client.emit(CLIENT_EVENTS.QUEUE_JOIN, {});
    const err = await errPromise;
    expect(err.code).toBe('banned');
    expect(runtime.getQueue().size()).toBe(0);
  });
});
