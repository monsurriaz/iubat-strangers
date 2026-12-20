import express, { type Request, type Response, type Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';
import { hashIp } from '../modules/auth/guest.js';
import { InMemoryRateLimiter } from '../modules/auth/rateLimit.js';

const feedbackSchema = z.object({
  message: z.string().trim().min(3).max(1500),
  contact: z.string().trim().max(150).optional(),
});

export interface FeedbackStore {
  createFeedback(message: string, contact: string | null): Promise<void>;
}

export function createPgFeedbackStore(db: pg.Pool): FeedbackStore {
  return {
    async createFeedback(message, contact) {
      await db.query(`INSERT INTO feedback (message, contact) VALUES ($1, $2)`, [message, contact]);
    },
  };
}

export function createFeedbackRouter(
  config: AppConfig,
  feedbackStore: FeedbackStore,
  now: () => number = () => Date.now(),
): Router {
  const router = express.Router();
  const limiter = new InMemoryRateLimiter(5, 3_600_000, now);

  router.post('/feedback', async (req: Request, res: Response) => {
    const ipHash = hashIp(req.ip || req.socket.remoteAddress || 'unknown', config.serverPepper);
    const limit = limiter.consume(ipHash);
    if (!limit.allowed) {
      res.status(429).json({ error: 'Too many feedback submissions. Please try again later.' });
      return;
    }

    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please write at least 3 characters of feedback.' });
      return;
    }

    try {
      await feedbackStore.createFeedback(
        parsed.data.message,
        parsed.data.contact && parsed.data.contact.length > 0 ? parsed.data.contact : null,
      );
      logger.info('feedback.submitted', { length: parsed.data.message.length });
      res.status(201).json({ ok: true });
    } catch (err) {
      logger.error('feedback.error', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Unable to submit feedback right now.' });
    }
  });

  return router;
}
