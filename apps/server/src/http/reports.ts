import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import { REPORT_REASONS } from '@iubat-strangers/shared';
import type { AppConfig } from '../config.js';
import { logger } from '../logger.js';
import { InMemoryRateLimiter } from '../modules/auth/rateLimit.js';
import type { MetricsCollector } from '../modules/metrics/counters.js';
import type { ReportStore } from '../modules/moderation/reports.js';
import type { BufferedMessage } from '../modules/rooms/ramBuffer.js';
import type { RoomReportContext } from '../sockets/chat.js';
import { createRequireUserAuth, type AuthenticatedRequest } from './auth.js';

const clientSnapshotItemSchema = z.object({
  id: z.string().max(160),
  senderId: z.string().max(64),
  text: z.string().max(1000),
  flagged: z.boolean(),
  at: z.string().max(64),
});

const reportBodySchema = z.object({
  context: z.enum(['stranger', 'friend']),
  roomId: z.string().min(1).max(128).optional(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(500).optional(),
  clientSnapshot: z.array(clientSnapshotItemSchema).max(30).optional(),
});

export interface CreateReportsRouterOptions {
  config: AppConfig;
  reportStore: ReportStore;
  getReportContextForRoom: (reporterId: string, roomId: string) => RoomReportContext | null;
  metrics?: MetricsCollector;
  now?: () => number;
}

export function createReportsRouter({
  config,
  reportStore,
  getReportContextForRoom,
  metrics,
  now = () => Date.now(),
}: CreateReportsRouterOptions): Router {
  const router = express.Router();
  const requireUserAuth = createRequireUserAuth(config, now);
  const reportLimiter = new InMemoryRateLimiter(
    config.reportRateLimitMax,
    config.reportRateLimitWindowMs,
    now,
  );

  // POST /reports { context, roomId, reason, note?, clientSnapshot? }
  router.post('/reports', requireUserAuth, async (req: AuthenticatedRequest, res: Response) => {
    const reporterId = req.userId;
    if (!reporterId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const limit = reportLimiter.consume(reporterId);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many reports submitted. Please try again later.',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    const parsed = reportBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid report payload.' });
      return;
    }

    const { context, roomId, reason, note, clientSnapshot } = parsed.data;
    if (context !== 'stranger' || !roomId) {
      res.status(400).json({ error: 'Unsupported report context.' });
      return;
    }

    const serverCtx = getReportContextForRoom(reporterId, roomId);
    const evidence: BufferedMessage[] = serverCtx
      ? serverCtx.evidence
      : (clientSnapshot ?? []).slice(-config.reportBufferSize);

    const evidenceSource = serverCtx ? serverCtx.evidenceSource : 'client';
    const reportedId = serverCtx?.reportedId ?? reporterId;

    try {
      const created = await reportStore.createReport({
        reporterId,
        reportedId,
        context,
        reason,
        note: note?.trim() || undefined,
        evidence,
        evidenceSource,
      });

      metrics?.incReportFiled();
      logger.info('moderation.report_created', {
        reportId: created.id,
        reason,
        evidenceSource,
        evidenceCount: evidence.length,
      });

      res.status(201).json({ ok: true, reportId: created.id });
    } catch (err) {
      logger.error('moderation.report_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: 'Unable to submit report right now.' });
    }
  });

  return router;
}
