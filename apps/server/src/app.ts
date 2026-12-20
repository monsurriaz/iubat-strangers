import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { HealthResponse, OnlineStatsResponse } from '@iubat-strangers/shared';
import type { AppConfig } from './config.js';
import { createAdminRouter } from './http/admin.js';
import { createAuthRouter } from './http/auth.js';
import { createBlocksRouter } from './http/blocks.js';
import { createFeedbackRouter, type FeedbackStore } from './http/feedback.js';
import { createReportsRouter } from './http/reports.js';
import { logger } from './logger.js';
import type { AdminStore } from './modules/auth/admin.js';
import type { UserStore } from './modules/auth/guest.js';
import type { AdminDashboardStats, MetricsCollector } from './modules/metrics/counters.js';
import type { ProfanityMatcher } from './modules/moderation/profanity.js';
import type { ReportStore } from './modules/moderation/reports.js';
import type { RoomReportContext } from './sockets/chat.js';

export interface CreateAppOptions {
  config: AppConfig;
  checkDb: () => Promise<boolean>;
  userStore?: UserStore;
  reportStore?: ReportStore;
  adminStore?: AdminStore;
  feedbackStore?: FeedbackStore;
  profanityMatcher?: ProfanityMatcher;
  metrics?: MetricsCollector;
  getDashboardStats?: () => Promise<AdminDashboardStats>;
  getOnlineCount?: () => number;
  blockByRoom?: (blockerId: string, roomId: string) => Promise<{ blocked: boolean }>;
  getReportContextForRoom?: (reporterId: string, roomId: string) => RoomReportContext | null;
  now?: () => number;
}

const API_PREFIXES = [
  '/health',
  '/auth',
  '/me',
  '/stats',
  '/friends',
  '/blocks',
  '/reports',
  '/admin/',
  '/socket.io',
];

export function createApp({
  config,
  checkDb,
  userStore,
  reportStore,
  adminStore,
  feedbackStore,
  profanityMatcher,
  metrics,
  getDashboardStats,
  getOnlineCount,
  blockByRoom,
  getReportContextForRoom,
  now,
}: CreateAppOptions): Express {
  const app = express();

  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://challenges.cloudflare.com'],
          frameSrc: ['https://challenges.cloudflare.com'],
          connectSrc: ["'self'", config.webOrigin, 'ws:', 'wss:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(
    cors({
      origin: config.webOrigin,
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (_req: Request, res: Response) => {
    const dbUp = await checkDb();
    const payload: HealthResponse = {
      status: dbUp ? 'ok' : 'error',
      db: dbUp ? 'up' : 'down',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    res.status(dbUp ? 200 : 503).json(payload);
  });

  // Public online stats endpoint (cached for 5 s per spec 17)
  let cachedOnline = { count: 0, expiresAt: 0 };
  app.get('/stats/online', (_req: Request, res: Response) => {
    const currentMs = (now ?? (() => Date.now()))();
    if (currentMs >= cachedOnline.expiresAt) {
      cachedOnline = {
        count: getOnlineCount ? getOnlineCount() : 0,
        expiresAt: currentMs + config.presenceBroadcastMs,
      };
    }
    const payload: OnlineStatsResponse = { online: cachedOnline.count };
    res.status(200).json(payload);
  });

  if (userStore) {
    app.use(createAuthRouter({ config, userStore, metrics, now }));
  }

  if (blockByRoom) {
    app.use(createBlocksRouter({ config, blockByRoom, now }));
  }

  if (reportStore && getReportContextForRoom) {
    app.use(createReportsRouter({ config, reportStore, getReportContextForRoom, metrics, now }));
  }

  if (feedbackStore) {
    app.use(createFeedbackRouter(config, feedbackStore, now));
  }

  if (adminStore && profanityMatcher) {
    app.use(createAdminRouter({ config, adminStore, profanityMatcher, getDashboardStats, now }));
  }

  // Single-service production mode: serve built web assets from apps/web/dist
  const indexHtmlPath = path.join(config.webDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(config.webDistDir, { index: false }));

    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (
        API_PREFIXES.some((prefix) =>
          prefix.endsWith('/')
            ? req.path.startsWith(prefix)
            : req.path === prefix || req.path.startsWith(`${prefix}/`),
        )
      ) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error('http.unhandled_error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
