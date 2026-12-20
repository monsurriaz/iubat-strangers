import http from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { createShutdownHandler } from '../shutdown.js';

describe('createShutdownHandler', () => {
  it('flips queue flag, emits server:restarting, flushes counters, and closes resources', async () => {
    const httpServer = http.createServer();
    const events: string[] = [];
    const emitRestarting = vi.fn((payload) => {
      events.push(`emit:${payload.inSeconds}`);
    });
    const flushCounters = vi.fn(async () => {
      events.push('flush');
    });
    const closeSocketServer = vi.fn(async () => {
      events.push('closeSocket');
    });
    const closeDatabase = vi.fn(async () => {
      events.push('closeDb');
    });
    const exit = vi.fn();

    const handler = createShutdownHandler({
      httpServer,
      emitRestarting,
      flushCounters,
      closeSocketServer,
      closeDatabase,
      graceMs: 25_000,
      exit,
    });

    expect(handler.isShuttingDown()).toBe(false);
    await handler.shutdown('SIGTERM');
    expect(handler.isShuttingDown()).toBe(true);

    expect(emitRestarting).toHaveBeenCalledWith({ inSeconds: 25 });
    expect(flushCounters).toHaveBeenCalledTimes(1);
    expect(closeSocketServer).toHaveBeenCalledTimes(1);
    expect(closeDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(events).toEqual(['emit:25', 'flush', 'closeSocket', 'closeDb']);

    // Idempotent if called twice
    await handler.shutdown('SIGINT');
    expect(flushCounters).toHaveBeenCalledTimes(1);
  });
});
