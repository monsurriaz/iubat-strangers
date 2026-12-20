import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import type { GuestAuthResponse, MeResponse, RestoreAuthResponse } from '@iubat-strangers/shared';
import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';
import type { MetricsCollector } from '../modules/metrics/counters.js';
import {
  generateBackupCode,
  hashBackupCode,
  hashIp,
  isValidBackupCode,
  type UserStore,
} from '../modules/auth/guest.js';
import { InMemoryRateLimiter } from '../modules/auth/rateLimit.js';
import { signUserToken, verifyUserToken } from '../modules/auth/session.js';

const restoreBodySchema = z.object({
  code: z.string().min(1).max(64),
});

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

export interface CreateAuthRouterOptions {
  config: AppConfig;
  userStore: UserStore;
  metrics?: MetricsCollector;
  now?: () => number;
}

function getClientIpHash(req: Request, pepper: string): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return hashIp(ip, pepper);
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

export function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

export function createRequireUserAuth(config: AppConfig, now: () => number = () => Date.now()) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const claims = verifyUserToken(token, config.jwtSecret, now());
    if (!claims) {
      res.status(401).json({ error: 'Invalid or expired session.' });
      return;
    }

    req.userId = claims.sub;
    next();
  };
}

export function createAuthRouter({
  config,
  userStore,
  metrics,
  now = () => Date.now(),
}: CreateAuthRouterOptions): Router {
  const router = express.Router();

  const restoreLimiter = new InMemoryRateLimiter(
    config.restoreRateLimitMax,
    config.restoreRateLimitWindowMs,
    now,
  );
  const guestCreateLimiter = new InMemoryRateLimiter(
    config.guestCreateRateLimitMax,
    config.guestCreateRateLimitWindowMs,
    now,
  );

  const requireUserAuth = createRequireUserAuth(config, now);

  // POST /auth/guest -> { userId, sessionToken, backupCode }
  router.post('/auth/guest', async (req: Request, res: Response) => {
    const ipHash = getClientIpHash(req, config.serverPepper);
    const limit = guestCreateLimiter.consume(ipHash);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many requests. Please try again later.',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    try {
      let backupCode = '';
      let created: { id: string } | null = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        backupCode = generateBackupCode();
        const keyHash = hashBackupCode(backupCode);
        try {
          created = await userStore.createGuest(keyHash);
          break;
        } catch (err) {
          if (attempt === 0 && isUniqueViolation(err)) {
            continue;
          }
          throw err;
        }
      }

      if (!created) {
        res.status(500).json({ error: 'Unable to create guest session.' });
        return;
      }

      const sessionToken = signUserToken(
        created.id,
        config.jwtSecret,
        config.userJwtTtlDays,
        now(),
      );

      metrics?.incNewGuest();
      logger.info('auth.guest_created', { userId: created.id, ipHash: ipHash.slice(0, 12) });

      const payload: GuestAuthResponse = {
        userId: created.id,
        sessionToken,
        backupCode,
      };
      res.status(201).json(payload);
    } catch (err) {
      logger.error('auth.guest_create_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Unable to create guest session.' });
    }
  });

  // POST /auth/restore { code } -> { userId, sessionToken }
  router.post('/auth/restore', async (req: Request, res: Response) => {
    const ipHash = getClientIpHash(req, config.serverPepper);
    const limit = restoreLimiter.consume(ipHash);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      logger.warn('auth.restore_rate_limited', { ipHash: ipHash.slice(0, 12) });
      res.status(429).json({
        error: 'Too many restore attempts. Please try again later.',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    const parsed = restoreBodySchema.safeParse(req.body);
    if (!parsed.success || !isValidBackupCode(parsed.data.code)) {
      logger.warn('auth.restore_failed', { reason: 'invalid_format', ipHash: ipHash.slice(0, 12) });
      res.status(401).json({ error: 'Invalid backup code.' });
      return;
    }

    try {
      const keyHash = hashBackupCode(parsed.data.code);
      const user = await userStore.findByKeyHash(keyHash);
      if (!user || user.status === 'merged') {
        logger.warn('auth.restore_failed', { reason: 'not_found', ipHash: ipHash.slice(0, 12) });
        res.status(401).json({ error: 'Invalid backup code.' });
        return;
      }

      await userStore.touchLastSeen(user.id);

      const sessionToken = signUserToken(user.id, config.jwtSecret, config.userJwtTtlDays, now());

      logger.info('auth.guest_restored', { userId: user.id, ipHash: ipHash.slice(0, 12) });

      const payload: RestoreAuthResponse = {
        userId: user.id,
        sessionToken,
      };
      res.status(200).json(payload);
    } catch (err) {
      logger.error('auth.restore_error', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Unable to restore session.' });
    }
  });

  // GET /me -> { userId, isVerified }
  router.get('/me', requireUserAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    try {
      const user = await userStore.findById(userId);
      if (!user || user.status === 'merged') {
        res.status(401).json({ error: 'Invalid or expired session.' });
        return;
      }

      const payload: MeResponse = {
        userId: user.id,
        isVerified: config.featureEmailVerification ? user.isVerified : false,
      };
      res.status(200).json(payload);
    } catch (err) {
      logger.error('auth.me_error', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Unable to fetch session.' });
    }
  });

  return router;
}
