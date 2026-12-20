import express, { type Response, type Router } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { createRequireUserAuth, type AuthenticatedRequest } from './auth.js';

const blockBodySchema = z.object({
  roomId: z.string().min(1).max(128),
});

export interface CreateBlocksRouterOptions {
  config: AppConfig;
  blockByRoom: (blockerId: string, roomId: string) => Promise<{ blocked: boolean }>;
  now?: () => number;
}

export function createBlocksRouter({
  config,
  blockByRoom,
  now = () => Date.now(),
}: CreateBlocksRouterOptions): Router {
  const router = express.Router();
  const requireUserAuth = createRequireUserAuth(config, now);

  // POST /blocks { roomId }
  router.post('/blocks', requireUserAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const parsed = blockBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid block request.' });
      return;
    }

    const result = await blockByRoom(userId, parsed.data.roomId);
    if (!result.blocked) {
      res.status(404).json({ error: 'Chat not found or expired.' });
      return;
    }

    res.status(200).json({ ok: true });
  });

  return router;
}
