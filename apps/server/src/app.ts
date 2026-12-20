import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { HealthResponse } from '@iubat-strangers/shared';
import type { AppConfig } from './config.js';
import { logger } from './logger.js';

export interface CreateAppOptions {
  config: AppConfig;
  checkDb: () => Promise<boolean>;
}

const API_PREFIXES = [
  '/health',
  '/auth',
  '/me',
  '/stats',
  '/friends',
  '/blocks',
  '/reports',
  '/feedback',
  '/admin',
  '/socket.io',
];

export function createApp({ config, checkDb }: CreateAppOptions): Express {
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

  // Single-service production mode: serve built web assets from apps/web/dist
  const indexHtmlPath = path.join(config.webDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(config.webDistDir, { index: false }));

    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (API_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))) {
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
