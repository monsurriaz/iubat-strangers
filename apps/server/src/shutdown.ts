import type http from 'node:http';
import { SERVER_EVENTS, type ServerRestartingPayload } from '@iubat-strangers/shared';
import { logger } from './logger.js';

export interface ShutdownState {
  isShuttingDown: () => boolean;
  shutdown: (signal: string) => Promise<void>;
}

export interface CreateShutdownHandlerOptions {
  httpServer: http.Server;
  emitRestarting: (payload: ServerRestartingPayload) => void;
  closeSocketServer: () => Promise<void>;
  closeDatabase: () => Promise<void>;
  flushCounters: () => Promise<void>;
  graceMs: number;
  exit?: (code: number) => void;
}

export function createShutdownHandler(options: CreateShutdownHandlerOptions): ShutdownState {
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;

  const shutdown = (signal: string): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;

    shutdownPromise = (async () => {
      const inSeconds = Math.max(1, Math.floor(options.graceMs / 1000));
      logger.info('server.shutdown_start', { signal, inSeconds });

      // 1. Notify connected clients so they can show the update banner
      try {
        options.emitRestarting({ inSeconds });
      } catch (err) {
        logger.warn('server.emit_restarting_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      }

      // 2. Flush in-memory counters to Postgres (skeleton; populated in Phase 10)
      try {
        await options.flushCounters();
      } catch (err) {
        logger.error('server.flush_counters_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      }

      // 3. Close Socket.IO, HTTP server, and database pool
      try {
        await options.closeSocketServer();
      } catch (err) {
        logger.warn('server.socket_close_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      }

      await new Promise<void>((resolve) => {
        if (!options.httpServer.listening) {
          resolve();
          return;
        }
        options.httpServer.close(() => resolve());
      });

      try {
        await options.closeDatabase();
      } catch (err) {
        logger.warn('server.db_close_failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      }

      logger.info('server.shutdown_complete', {
        signal,
        emittedEvent: SERVER_EVENTS.SERVER_RESTARTING,
      });
      options.exit?.(0);
    })();

    return shutdownPromise;
  };

  return {
    isShuttingDown: () => shuttingDown,
    shutdown,
  };
}
