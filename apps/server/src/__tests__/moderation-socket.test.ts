import http from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@iubat-strangers/shared';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { signUserToken } from '../modules/auth/session.js';
import { createInMemoryBlockStore } from '../modules/moderation/blocks.js';
import { ProfanityMatcher, loadSeedBannedWords } from '../modules/moderation/profanity.js';
import { createInMemoryReportStore } from '../modules/moderation/reports.js';
import { createInMemoryModerationStore } from '../modules/moderation/strikes.js';
import { attachChatSockets } from '../sockets/chat.js';

type TestClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T = unknown>(
  socket: TestClient,
  event: keyof ServerToClientEvents,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for event ${String(event)}`));
    }, 4000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (socket as any).once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function createModerationTestServer() {
  const cfg = loadConfig({
    WEB_DIST_DIR: '/nonexistent-dist-path',
    JWT_SECRET: 'test-mod-jwt-secret-123456',
    SERVER_PEPPER: 'test-mod-pepper-123456',
    MATCHER_TICK_MS: '50',
    PRESENCE_BROADCAST_MS: '500',
    STRIKE_COOLDOWN_1_THRESHOLD: '3',
    STRIKE_COOLDOWN_1_MS: '300000',
    MSG_RATE_LIMIT_MAX: '20',
  });

  const blockStore = createInMemoryBlockStore();
  const moderationStore = createInMemoryModerationStore(cfg);
  const { store: reportStore, reports } = createInMemoryReportStore();
  const profanityMatcher = new ProfanityMatcher(loadSeedBannedWords());

  let getOnline = () => 0;
  let blockFn: (blockerId: string, roomId: string) => Promise<{ blocked: boolean }> = async () => ({
    blocked: false,
  });
  let reportCtxFn: ReturnType<typeof attachChatSockets>['getReportContextForRoom'] = () => null;

  const app = createApp({
    config: cfg,
    checkDb: async () => true,
    reportStore,
    getOnlineCount: () => getOnline(),
    blockByRoom: (b, r) => blockFn(b, r),
    getReportContextForRoom: (r, id) => reportCtxFn(r, id),
  });

  const httpServer = http.createServer(app);
  const runtime = attachChatSockets({
    httpServer,
    config: cfg,
    blockStore,
    moderationStore,
    profanityMatcher,
    isAcceptingQueueJoins: () => true,
    verifyTurnstile: async () => true,
  });

  getOnline = runtime.getOnlineCount;
  blockFn = runtime.blockByRoom;
  reportCtxFn = runtime.getReportContextForRoom;

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    cfg,
    app,
    reports,
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      await runtime.close();
      await new Promise<void>((resolve) => {
        if (!httpServer.listening) {
          resolve();
          return;
        }
        httpServer.close(() => resolve());
      });
    },
  };
}

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe('Phase 4 moderation socket + report integration', () => {
  it('flags offensive messages, nudges personal info, triggers cooldowns, and attaches RAM buffer to reports', async () => {
    const srv = await createModerationTestServer();
    cleanups.push(srv.close);

    const tokenA = signUserToken('mod-user-a', srv.cfg.jwtSecret, 30);
    const tokenB = signUserToken('mod-user-b', srv.cfg.jwtSecret, 30);

    const cA: TestClient = ioClient(srv.url, {
      auth: { token: tokenA },
      transports: ['websocket'],
      reconnection: false,
    });
    const cB: TestClient = ioClient(srv.url, {
      auth: { token: tokenB },
      transports: ['websocket'],
      reconnection: false,
    });
    cleanups.push(async () => {
      cA.disconnect();
      cB.disconnect();
    });

    await Promise.all([
      waitForEvent(cA, SERVER_EVENTS.PRESENCE_COUNT),
      waitForEvent(cB, SERVER_EVENTS.PRESENCE_COUNT),
    ]);

    const mA = waitForEvent<{ roomId: string }>(cA, SERVER_EVENTS.MATCH_FOUND);
    const mB = waitForEvent<{ roomId: string }>(cB, SERVER_EVENTS.MATCH_FOUND);
    cA.emit(CLIENT_EVENTS.QUEUE_JOIN, {});
    cB.emit(CLIENT_EVENTS.QUEUE_JOIN, {});
    const [matchA] = await Promise.all([mA, mB]);

    // 1. Personal-info nudge: not flagged/blurred, sender gets personal_info warning
    const piAckP = waitForEvent<{ flagged: boolean }>(cA, SERVER_EVENTS.CHAT_ACK);
    const piMsgP = waitForEvent<{ flagged: boolean }>(cB, SERVER_EVENTS.CHAT_MESSAGE);
    const piWarnP = waitForEvent<{ code: string }>(cA, SERVER_EVENTS.CHAT_WARNING);
    cA.emit(CLIENT_EVENTS.CHAT_MESSAGE, { clientId: 'pi-1', text: 'text me 01712345678' });
    const [piAck, piMsg, piWarn] = await Promise.all([piAckP, piMsgP, piWarnP]);
    expect(piAck.flagged).toBe(false);
    expect(piMsg.flagged).toBe(false);
    expect(piWarn.code).toBe('personal_info');

    // 2. Repeated offensive messages (3 strikes of severity >= 2) -> cooldown
    for (let i = 1; i <= 3; i++) {
      const ackP = waitForEvent<{ flagged: boolean }>(cA, SERVER_EVENTS.CHAT_ACK);
      const msgP = waitForEvent<{ flagged: boolean }>(cB, SERVER_EVENTS.CHAT_MESSAGE);
      const warnP = waitForEvent<{ code: string }>(cA, SERVER_EVENTS.CHAT_WARNING);
      cA.emit(CLIENT_EVENTS.CHAT_MESSAGE, { clientId: `off-${i}`, text: 'you are b@dw0rd' });
      const [ack, msg, warn] = await Promise.all([ackP, msgP, warnP]);
      expect(ack.flagged).toBe(true);
      expect(msg.flagged).toBe(true);
      expect(warn.code).toBe('offensive');
    }

    // 3rd strike also triggers cooldown warning & blocks next queue:join
    cA.emit(CLIENT_EVENTS.CHAT_LEAVE, { reason: 'end' });
    await waitForEvent(cB, SERVER_EVENTS.CHAT_PARTNER_LEFT);

    const cooldownWarnP = waitForEvent<{ code: string; retryAt?: string }>(
      cA,
      SERVER_EVENTS.CHAT_WARNING,
    );
    cA.emit(CLIENT_EVENTS.QUEUE_JOIN, {});
    const cooldownWarn = await cooldownWarnP;
    expect(cooldownWarn.code).toBe('cooldown');
    expect(cooldownWarn.retryAt).toBeDefined();

    // 3. Report submitted by B even after A left (within 60s grace) attaches server_buffer evidence
    const reportRes = await request(srv.app)
      .post('/reports')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        context: 'stranger',
        roomId: matchA.roomId,
        reason: 'harassment_or_threats',
        note: 'Used offensive language',
      });
    expect(reportRes.status).toBe(201);
    expect(srv.reports).toHaveLength(1);
    expect(srv.reports[0]?.evidenceSource).toBe('server_buffer');
    expect(srv.reports[0]?.reportedId).toBe('mod-user-a');
    expect(srv.reports[0]?.evidence).toHaveLength(4);

    // 4. Report for unknown/expired room uses client snapshot
    const clientReportRes = await request(srv.app)
      .post('/reports')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        context: 'stranger',
        roomId: 'expired-room-id',
        reason: 'other',
        clientSnapshot: [
          {
            id: 'c1',
            senderId: 'stranger',
            text: 'snapshot msg',
            flagged: false,
            at: '2026-01-01T00:00:00Z',
          },
        ],
      });
    expect(clientReportRes.status).toBe(201);
    expect(srv.reports[1]?.evidenceSource).toBe('client');
    expect(srv.reports[1]?.evidence).toHaveLength(1);
  });
});
