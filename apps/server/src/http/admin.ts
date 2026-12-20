import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';
import {
  decryptTotpSecret,
  hashAdminEmail,
  signAdminToken,
  verifyAdminToken,
  verifyPassword,
  verifyTotpCode,
  type AdminStore,
} from '../modules/auth/admin.js';
import { hashIp } from '../modules/auth/guest.js';
import type { AdminDashboardStats } from '../modules/metrics/counters.js';
import type { ProfanityMatcher } from '../modules/moderation/profanity.js';
import { extractBearerToken } from './auth.js';

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
  totp: z.string().min(6).max(12),
});

const patchReportSchema = z.object({
  status: z.enum(['actioned', 'dismissed']),
});

const banBodySchema = z.object({
  userId: z.string().uuid(),
  reason: z.string().max(300).optional(),
  durationHours: z
    .number()
    .positive()
    .max(24 * 365)
    .nullable()
    .optional(),
});

const addWordSchema = z.object({
  word: z.string().min(1).max(100),
  lang: z.enum(['en', 'bn', 'banglish']),
  severity: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});

interface AdminRequest extends Request {
  adminId?: string;
}

interface FailureRecord {
  failures: number[];
  lockedUntil: number;
}

export interface CreateAdminRouterOptions {
  config: AppConfig;
  adminStore: AdminStore;
  profanityMatcher: ProfanityMatcher;
  getDashboardStats?: () => Promise<AdminDashboardStats>;
  now?: () => number;
}

const GENERIC_LOGIN_ERROR = 'Invalid credentials.';

export function createAdminRouter({
  config,
  adminStore,
  profanityMatcher,
  getDashboardStats,
  now = () => Date.now(),
}: CreateAdminRouterOptions): Router {
  const router = express.Router();
  const failureMap = new Map<string, FailureRecord>();
  const lockoutWindowMs = config.adminLoginLockoutMinutes * 60_000;

  const getIpHash = (req: Request): string => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    return hashIp(ip, config.serverPepper);
  };

  const getParam = (req: Request, name: string): string | null => {
    const val = req.params[name];
    return typeof val === 'string' && val.length > 0 ? val : null;
  };

  const isLockedOut = (key: string, currentMs: number): boolean => {
    const rec = failureMap.get(key);
    if (!rec) return false;
    if (rec.lockedUntil > currentMs) return true;
    rec.failures = rec.failures.filter((ts) => ts > currentMs - lockoutWindowMs);
    if (rec.failures.length === 0) {
      failureMap.delete(key);
    }
    return false;
  };

  const recordFailure = (key: string, currentMs: number): void => {
    const rec = failureMap.get(key) ?? { failures: [], lockedUntil: 0 };
    rec.failures = rec.failures.filter((ts) => ts > currentMs - lockoutWindowMs);
    rec.failures.push(currentMs);
    if (rec.failures.length >= config.adminLoginMaxFailures) {
      rec.lockedUntil = currentMs + lockoutWindowMs;
    }
    failureMap.set(key, rec);
  };

  const clearFailures = (key: string): void => {
    failureMap.delete(key);
  };

  const requireAdminAuth = (req: AdminRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    const claims = verifyAdminToken(token, config.jwtSecret, now());
    if (!claims) {
      res.status(401).json({ error: 'Invalid or expired admin session.' });
      return;
    }
    req.adminId = claims.sub;
    next();
  };

  // POST /admin/login { email, password, totp } (spec 25.2 — no email sent, no public signup)
  router.post('/admin/login', async (req: Request, res: Response) => {
    const currentMs = now();
    const ipHash = getIpHash(req);
    const parsed = loginSchema.safeParse(req.body);

    const rawEmail = parsed.success ? parsed.data.email.trim().toLowerCase() : 'invalid';
    const emailHash = hashAdminEmail(rawEmail, config.serverPepper);
    const lockoutKey = `${ipHash}:${emailHash}`;

    if (isLockedOut(lockoutKey, currentMs) || isLockedOut(ipHash, currentMs)) {
      logger.warn('admin.login_locked', { ipHash: ipHash.slice(0, 12) });
      res.status(429).json({ error: GENERIC_LOGIN_ERROR });
      return;
    }

    if (!parsed.success) {
      recordFailure(lockoutKey, currentMs);
      recordFailure(ipHash, currentMs);
      res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      return;
    }

    const { password, totp } = parsed.data;
    const isAllowlisted = config.adminEmails.includes(rawEmail);
    if (!isAllowlisted) {
      recordFailure(lockoutKey, currentMs);
      recordFailure(ipHash, currentMs);
      logger.warn('admin.login_rejected', {
        reason: 'not_allowlisted',
        ipHash: ipHash.slice(0, 12),
      });
      res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      return;
    }

    try {
      const admin = await adminStore.findAdminByEmailHash(emailHash);
      if (!admin) {
        recordFailure(lockoutKey, currentMs);
        recordFailure(ipHash, currentMs);
        res.status(401).json({ error: GENERIC_LOGIN_ERROR });
        return;
      }

      const passwordOk = verifyPassword(password, admin.passwordHash);
      const totpSecret = decryptTotpSecret(
        admin.totpSecretEncrypted,
        config.adminTotpEncryptionKey,
      );
      const totpOk = totpSecret ? verifyTotpCode(totpSecret, totp, currentMs) : false;

      if (!passwordOk || !totpOk) {
        recordFailure(lockoutKey, currentMs);
        recordFailure(ipHash, currentMs);
        logger.warn('admin.login_rejected', {
          reason: 'bad_credentials',
          ipHash: ipHash.slice(0, 12),
        });
        res.status(401).json({ error: GENERIC_LOGIN_ERROR });
        return;
      }

      clearFailures(lockoutKey);
      clearFailures(ipHash);

      await adminStore.touchAdminLogin(admin.id);
      await adminStore.writeAudit(admin.id, 'admin.login', null, null, ipHash);

      const adminToken = signAdminToken(
        admin.id,
        config.jwtSecret,
        config.adminJwtTtlHours,
        currentMs,
      );
      res.status(200).json({ adminToken });
    } catch (err) {
      logger.error('admin.login_error', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Unable to process login.' });
    }
  });

  // GET /admin/dashboard
  router.get('/admin/dashboard', requireAdminAuth, async (_req: AdminRequest, res: Response) => {
    if (!getDashboardStats) {
      res.status(501).json({ error: 'Dashboard stats unavailable.' });
      return;
    }
    const stats = await getDashboardStats();
    res.status(200).json({ stats });
  });

  // GET /admin/reports?status=open|actioned|dismissed
  router.get('/admin/reports', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const statusParam = req.query.status;
    const status =
      statusParam === 'open' || statusParam === 'actioned' || statusParam === 'dismissed'
        ? statusParam
        : undefined;
    const reports = await adminStore.listReports(status);
    res.status(200).json({ reports });
  });

  // PATCH /admin/reports/:id { status: 'actioned' | 'dismissed' }
  router.patch('/admin/reports/:id', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const adminId = req.adminId;
    const reportId = getParam(req, 'id');
    if (!adminId || !reportId) {
      res.status(400).json({ error: 'Invalid report request.' });
      return;
    }
    const parsed = patchReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }

    const updated = await adminStore.updateReportStatus(reportId, parsed.data.status, adminId);
    if (!updated) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    await adminStore.writeAudit(
      adminId,
      `report.${parsed.data.status}`,
      reportId,
      null,
      getIpHash(req),
    );
    res.status(200).json({ ok: true });
  });

  // GET /admin/users/:id
  router.get('/admin/users/:id', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const userId = getParam(req, 'id');
    if (!userId || !z.string().uuid().safeParse(userId).success) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const user = await adminStore.lookupUser(userId);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.status(200).json({ user });
  });

  // POST /admin/bans { userId, reason?, durationHours? }
  router.post('/admin/bans', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const adminId = req.adminId;
    if (!adminId) return;

    const parsed = banBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid ban payload.' });
      return;
    }

    const { userId, reason, durationHours } = parsed.data;
    const untilIso =
      typeof durationHours === 'number'
        ? new Date(now() + durationHours * 3600_000).toISOString()
        : null;

    const result = await adminStore.banUser(userId, reason?.trim() || null, untilIso, adminId);
    if (!result) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    await adminStore.writeAudit(
      adminId,
      'user.ban',
      userId,
      { banId: result.banId, until: untilIso, reason: reason?.trim() || null },
      getIpHash(req),
    );
    res.status(201).json({ ok: true, banId: result.banId });
  });

  // DELETE /admin/bans/:id
  router.delete('/admin/bans/:id', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const adminId = req.adminId;
    const banId = getParam(req, 'id');
    if (!adminId || !banId) return;

    const revoked = await adminStore.revokeBan(banId);
    if (!revoked) {
      res.status(404).json({ error: 'Active ban not found.' });
      return;
    }

    await adminStore.writeAudit(adminId, 'user.unban', revoked.userId, { banId }, getIpHash(req));
    res.status(200).json({ ok: true });
  });

  // GET /admin/words
  router.get('/admin/words', requireAdminAuth, async (_req: AdminRequest, res: Response) => {
    const words = await adminStore.listBannedWords();
    res.status(200).json({ words });
  });

  // POST /admin/words { word, lang, severity }
  router.post('/admin/words', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const adminId = req.adminId;
    if (!adminId) return;

    const parsed = addWordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid word payload.' });
      return;
    }

    const added = await adminStore.addBannedWord(
      parsed.data.word,
      parsed.data.lang,
      parsed.data.severity,
    );
    const allWords = await adminStore.listBannedWords();
    profanityMatcher.reload(allWords);

    await adminStore.writeAudit(
      adminId,
      'words.add',
      added.word,
      { lang: added.lang, severity: added.severity },
      getIpHash(req),
    );
    res.status(201).json({ word: added });
  });

  // DELETE /admin/words/:id
  router.delete('/admin/words/:id', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const adminId = req.adminId;
    const idParam = getParam(req, 'id');
    const idNum = Number.parseInt(idParam ?? '', 10);
    if (!adminId || !Number.isFinite(idNum)) {
      res.status(400).json({ error: 'Invalid word ID.' });
      return;
    }

    const deleted = await adminStore.deleteBannedWord(idNum);
    if (!deleted) {
      res.status(404).json({ error: 'Word not found.' });
      return;
    }

    const allWords = await adminStore.listBannedWords();
    profanityMatcher.reload(allWords);

    await adminStore.writeAudit(adminId, 'words.delete', String(idNum), null, getIpHash(req));
    res.status(200).json({ ok: true });
  });

  // POST /admin/words/reload
  router.post('/admin/words/reload', requireAdminAuth, async (req: AdminRequest, res: Response) => {
    const adminId = req.adminId;
    if (!adminId) return;

    const allWords = await adminStore.listBannedWords();
    profanityMatcher.reload(allWords);

    await adminStore.writeAudit(
      adminId,
      'words.reload',
      null,
      { count: allWords.length },
      getIpHash(req),
    );
    res.status(200).json({ ok: true, count: allWords.length });
  });

  // GET /admin/audit
  router.get('/admin/audit', requireAdminAuth, async (_req: AdminRequest, res: Response) => {
    const logs = await adminStore.listAuditLogs(100);
    res.status(200).json({ logs });
  });

  return router;
}
