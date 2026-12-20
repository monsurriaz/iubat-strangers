import { describe, expect, it } from 'vitest';
import { MatchQueue } from '../modules/matching/queue.js';

describe('MatchQueue (Phase 3 random matching)', () => {
  it('pairs oldest waiting users atomically and removes them from the queue', () => {
    const queue = new MatchQueue();
    expect(
      queue.enqueue({
        userId: 'u1',
        socketId: 's1',
        joinedAt: 100,
        blockedIds: new Set(),
      }),
    ).toBe(true);
    expect(
      queue.enqueue({
        userId: 'u2',
        socketId: 's2',
        joinedAt: 200,
        blockedIds: new Set(),
      }),
    ).toBe(true);
    expect(
      queue.enqueue({
        userId: 'u3',
        socketId: 's3',
        joinedAt: 300,
        blockedIds: new Set(),
      }),
    ).toBe(true);

    // Duplicate user cannot enqueue twice
    expect(
      queue.enqueue({
        userId: 'u1',
        socketId: 's1-dup',
        joinedAt: 400,
        blockedIds: new Set(),
      }),
    ).toBe(false);

    const pairs = queue.tick();
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.[0].userId).toBe('u1');
    expect(pairs[0]?.[1].userId).toBe('u2');
    expect(queue.size()).toBe(1);
    expect(queue.hasUser('u3')).toBe(true);
  });

  it('never pairs blocked users in either direction', () => {
    const queue = new MatchQueue();
    queue.enqueue({
      userId: 'u1',
      socketId: 's1',
      joinedAt: 100,
      blockedIds: new Set(['u2']),
    });
    queue.enqueue({
      userId: 'u2',
      socketId: 's2',
      joinedAt: 200,
      blockedIds: new Set(),
    });

    expect(queue.tick()).toEqual([]);
    expect(queue.size()).toBe(2);

    // u3 is not blocked by u1 or u2 -> u1 pairs with u3
    queue.enqueue({
      userId: 'u3',
      socketId: 's3',
      joinedAt: 300,
      blockedIds: new Set(),
    });
    const pairs = queue.tick();
    expect(pairs).toHaveLength(1);
    expect(pairs[0]?.[0].userId).toBe('u1');
    expect(pairs[0]?.[1].userId).toBe('u3');
    expect(queue.hasUser('u2')).toBe(true);
  });
});
