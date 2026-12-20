import http from 'node:http';
import request from 'supertest';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

async function createTestServer() {
  const cfg = loadConfig({
    WEB_DIST_DIR: '/nonexistent-dist-path',
    JWT_SECRET: 'test-socket-jwt-secret-123456',
    SERVER_PEPPER: 'test-socket-pepper-123456',
    MATCHER_TICK_MS: '50',
    PRESENCE_BROADCAST_MS: '500',
    FEATURE_EMAIL_VERIFICATION: 'false',
  });

  const blockStore = createInMemoryBlockStore();
  let getOnline = () => 0;
  let blockFn: (blockerId: string, roomId: string) => Promise<{ blocked: boolean }> = async () => ({
    blocked: false,
  });

  const app = createApp({
    config: cfg,
    checkDb: async () => true,
    getOnlineCount: () => getOnline(),
    blockByRoom: (b, r) => blockFn(b, r),
  });

  const httpServer = http.createServer(app);
  const runtime = attachChatSockets({
    httpServer,
    config: cfg,
    blockStore,
    isAcceptingQueueJoins: () => true,
    verifyTurnstile: async () => true,
  });

  getOnline = runtime.getOnlineCount;
  blockFn = runtime.blockByRoom;

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const url = `http://127.0.0.1:${port}`;

  return {
    cfg,
    app,
    url,
    runtime,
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
  vi.restoreAllMocks();
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe('Phase 3 stranger chat sockets', () => {
  it('rejects unauthenticated sockets and updates presence:count on connect', async () => {
    const srv = await createTestServer();
    cleanups.push(srv.close);

    // Unauthenticated connection is rejected
    const badClient: TestClient = ioClient(srv.url, {
      auth: { token: 'invalid-token' },
      transports: ['websocket'],
      reconnection: false,
    });
    const connectError = await new Promise<Error>((resolve) => {
      badClient.on('connect_error', (err) => resolve(err));
    });
    expect(connectError.message).toBe('Unauthorized');
    badClient.disconnect();

    // Valid client receives presence:count
    const token1 = signUserToken('user-1', srv.cfg.jwtSecret, 30);
    const c1: TestClient = ioClient(srv.url, {
      auth: { token: token1 },
      transports: ['websocket'],
      reconnection: false,
    });
    cleanups.push(async () => {
      c1.disconnect();
    });

    const p1 = await waitForEvent<{ online: number }>(c1, SERVER_EVENTS.PRESENCE_COUNT);
    expect(p1.online).toBe(1);
  });

  it('pairs two clients, relays messages/typing/seen without logging bodies, and handles leave & block', async () => {
    const capturedLogs: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      capturedLogs.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      capturedLogs.push(String(chunk));
      return true;
    });

    const srv = await createTestServer();
    cleanups.push(srv.close);

    const tokenA = signUserToken('user-a', srv.cfg.jwtSecret, 30);
    const tokenB = signUserToken('user-b', srv.cfg.jwtSecret, 30);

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

    const matchAPromise = waitForEvent<{ roomId: string; partner?: unknown }>(
      cA,
      SERVER_EVENTS.MATCH_FOUND,
    );
    const matchBPromise = waitForEvent<{ roomId: string; partner?: unknown }>(
      cB,
      SERVER_EVENTS.MATCH_FOUND,
    );

    cA.emit(CLIENT_EVENTS.QUEUE_JOIN, { turnstileToken: 'test' });
    cB.emit(CLIENT_EVENTS.QUEUE_JOIN, { turnstileToken: 'test' });

    const [matchA, matchB] = await Promise.all([matchAPromise, matchBPromise]);
    expect(matchA.roomId).toBe(matchB.roomId);
    expect(matchA.partner).toBeUndefined(); // spec 25.1: no verified field while flag off

    // Typing indicator
    const typingPromise = waitForEvent<{ isTyping: boolean }>(cA, SERVER_EVENTS.CHAT_TYPING);
    cB.emit(CLIENT_EVENTS.CHAT_TYPING, { isTyping: true });
    expect(await typingPromise).toEqual({ isTyping: true });

    // Message relay + ack + seen
    const secretText = 'SUPER_SECRET_STRANGER_CHAT_MESSAGE_9911';
    const ackPromise = waitForEvent<{ clientId: string; id: string; flagged: boolean }>(
      cA,
      SERVER_EVENTS.CHAT_ACK,
    );
    const msgPromise = waitForEvent<{ id: string; text: string; flagged: boolean }>(
      cB,
      SERVER_EVENTS.CHAT_MESSAGE,
    );

    cA.emit(CLIENT_EVENTS.CHAT_MESSAGE, { clientId: 'cid-1', text: secretText });
    const [ack, msg] = await Promise.all([ackPromise, msgPromise]);
    expect(ack.clientId).toBe('cid-1');
    expect(msg.id).toBe(ack.id);
    expect(msg.text).toBe(secretText);
    expect(msg.flagged).toBe(false);

    const seenPromise = waitForEvent<{ upToId: string }>(cA, SERVER_EVENTS.CHAT_SEEN);
    cB.emit(CLIENT_EVENTS.CHAT_SEEN, { upToId: msg.id });
    expect(await seenPromise).toEqual({ upToId: msg.id });

    // Leave notifies partner
    const leftPromise = waitForEvent(cB, SERVER_EVENTS.CHAT_PARTNER_LEFT);
    cA.emit(CLIENT_EVENTS.CHAT_LEAVE, { reason: 'end' });
    await leftPromise;
    expect(srv.runtime.getRoomManager().count()).toBe(0);

    // Block via POST /blocks prevents future re-match
    const blockRes = await request(srv.app)
      .post('/blocks')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ roomId: matchA.roomId });
    expect(blockRes.status).toBe(200);

    cA.emit(CLIENT_EVENTS.QUEUE_JOIN, {});
    cB.emit(CLIENT_EVENTS.QUEUE_JOIN, {});
    await new Promise((r) => setTimeout(r, 180));
    expect(srv.runtime.getRoomManager().count()).toBe(0);

    // Automated privacy check: message body never appears in server logs
    const allLogs = capturedLogs.join('\n');
    expect(allLogs.length).toBeGreaterThan(0);
    expect(allLogs).not.toContain(secretText);
  });
});
