import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import {
  SERVER_EVENTS,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@iubat-strangers/shared';
import { createApp } from './app.js';
import { config } from './config.js';
import { checkDbHealth, closePool } from './db/pool.js';
import { logger } from './logger.js';
import { createShutdownHandler } from './shutdown.js';

const app = createApp({ config, checkDb: checkDbHealth });
const httpServer = http.createServer(app);

const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: config.webOrigin,
    credentials: true,
  },
  pingInterval: config.socketPingIntervalMs,
  pingTimeout: config.socketPingTimeoutMs,
});

const shutdownState = createShutdownHandler({
  httpServer,
  emitRestarting: (payload) => {
    io.emit(SERVER_EVENTS.SERVER_RESTARTING, payload);
  },
  closeSocketServer: () =>
    new Promise<void>((resolve) => {
      io.close(() => resolve());
    }),
  closeDatabase: closePool,
  flushCounters: async () => {
    // Phase 10 wires hourly/SIGTERM metrics counter flush to metrics_hourly and metrics_kv.
  },
  graceMs: config.shutdownGraceMs,
  exit: (code) => process.exit(code),
});

io.on('connection', (socket) => {
  logger.info('socket.connected', { socketId: socket.id });
  socket.on('disconnect', (reason) => {
    logger.info('socket.disconnected', { socketId: socket.id, reason });
  });
});

export function isAcceptingQueueJoins(): boolean {
  return !shutdownState.isShuttingDown();
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void shutdownState.shutdown(signal);
  });
}

httpServer.listen(config.port, '0.0.0.0', () => {
  logger.info('server.listening', {
    port: config.port,
    nodeEnv: config.nodeEnv,
    featureEmailVerification: config.featureEmailVerification,
    adminRequire2fa: config.adminRequire2fa,
    databaseSsl: config.databaseSsl,
    pingIntervalMs: config.socketPingIntervalMs,
  });
});
