import http from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { checkDbHealth, closePool, pool } from './db/pool.js';
import { logger } from './logger.js';
import { createPgAdminStore } from './modules/auth/admin.js';
import { createPgUserStore } from './modules/auth/guest.js';
import { createPgFeedbackStore } from './http/feedback.js';
import { createPgBlockStore } from './modules/moderation/blocks.js';
import {
  ProfanityMatcher,
  loadOrSeedBannedWords,
  loadSeedBannedWords,
} from './modules/moderation/profanity.js';
import { createPgReportStore } from './modules/moderation/reports.js';
import { createPgModerationStore } from './modules/moderation/strikes.js';
import { createShutdownHandler } from './shutdown.js';
import { attachChatSockets, type RoomReportContext } from './sockets/chat.js';

const userStore = createPgUserStore(pool);
const adminStore = createPgAdminStore(pool);
const feedbackStore = createPgFeedbackStore(pool);
const blockStore = createPgBlockStore(pool);
const reportStore = createPgReportStore(pool);
const moderationStore = createPgModerationStore(pool, config);
const profanityMatcher = new ProfanityMatcher(loadSeedBannedWords());

let shuttingDown = false;
let onlineCountFn = () => 0;
let blockByRoomFn: (
  blockerId: string,
  roomId: string,
) => Promise<{ blocked: boolean }> = async () => ({
  blocked: false,
});
let reportContextFn: (reporterId: string, roomId: string) => RoomReportContext | null = () => null;

const app = createApp({
  config,
  checkDb: checkDbHealth,
  userStore,
  reportStore,
  adminStore,
  feedbackStore,
  profanityMatcher,
  getOnlineCount: () => onlineCountFn(),
  blockByRoom: (blockerId, roomId) => blockByRoomFn(blockerId, roomId),
  getReportContextForRoom: (reporterId, roomId) => reportContextFn(reporterId, roomId),
});
const httpServer = http.createServer(app);

const chatRuntime = attachChatSockets({
  httpServer,
  config,
  blockStore,
  moderationStore,
  profanityMatcher,
  isAcceptingQueueJoins: () => !shuttingDown,
});

onlineCountFn = chatRuntime.getOnlineCount;
blockByRoomFn = chatRuntime.blockByRoom;
reportContextFn = chatRuntime.getReportContextForRoom;

const shutdownState = createShutdownHandler({
  httpServer,
  emitRestarting: (payload) => {
    shuttingDown = true;
    chatRuntime.emitRestarting(payload);
  },
  closeSocketServer: () => chatRuntime.close(),
  closeDatabase: closePool,
  flushCounters: async () => {
    // Phase 10 wires hourly/SIGTERM metrics counter flush to metrics_hourly and metrics_kv.
  },
  graceMs: config.shutdownGraceMs,
  exit: (code) => process.exit(code),
});

export function isAcceptingQueueJoins(): boolean {
  return !shutdownState.isShuttingDown();
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    shuttingDown = true;
    void shutdownState.shutdown(signal);
  });
}

void loadOrSeedBannedWords(pool)
  .then((words) => {
    profanityMatcher.reload(words);
    logger.info('moderation.words_loaded', { count: words.length });
  })
  .catch((err) => {
    logger.warn('moderation.words_load_failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  });

httpServer.listen(config.port, '0.0.0.0', () => {
  logger.info('server.listening', {
    port: config.port,
    nodeEnv: config.nodeEnv,
    featureEmailVerification: config.featureEmailVerification,
    adminRequire2fa: config.adminRequire2fa,
    databaseSsl: config.databaseSsl,
    pingIntervalMs: config.socketPingIntervalMs,
    matcherTickMs: config.matcherTickMs,
  });
});
