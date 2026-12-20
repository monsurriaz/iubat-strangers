export interface QueueEntry {
  userId: string;
  socketId: string;
  joinedAt: number;
  blockedIds: Set<string>;
}

/**
 * Single-process in-memory random matching queue.
 * Pairing runs synchronously inside tick() so a user can never be matched twice.
 */
export class MatchQueue {
  private readonly entries = new Map<string, QueueEntry>();

  enqueue(entry: QueueEntry): boolean {
    if (this.entries.has(entry.userId)) {
      return false;
    }
    this.entries.set(entry.userId, entry);
    return true;
  }

  hasUser(userId: string): boolean {
    return this.entries.has(userId);
  }

  removeByUserId(userId: string): boolean {
    return this.entries.delete(userId);
  }

  removeBySocketId(socketId: string): boolean {
    for (const [userId, entry] of this.entries.entries()) {
      if (entry.socketId === socketId) {
        this.entries.delete(userId);
        return true;
      }
    }
    return false;
  }

  addBlockPair(userA: string, userB: string): void {
    const entryA = this.entries.get(userA);
    if (entryA) entryA.blockedIds.add(userB);
    const entryB = this.entries.get(userB);
    if (entryB) entryB.blockedIds.add(userA);
  }

  size(): number {
    return this.entries.size;
  }

  /**
   * Atomically pairs waiting users (oldest first) respecting hard constraints:
   * - never pair the same user with themselves
   * - never pair blocked users (either direction)
   * Phase 7 extends this with interest/department scoring and relaxation.
   */
  tick(): Array<[QueueEntry, QueueEntry]> {
    const waiting = Array.from(this.entries.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const paired = new Set<string>();
    const matches: Array<[QueueEntry, QueueEntry]> = [];

    for (let i = 0; i < waiting.length; i++) {
      const u = waiting[i];
      if (!u || paired.has(u.userId)) continue;

      let best: QueueEntry | undefined;
      for (let j = i + 1; j < waiting.length; j++) {
        const v = waiting[j];
        if (!v || paired.has(v.userId)) continue;
        if (u.userId === v.userId) continue;
        if (u.blockedIds.has(v.userId) || v.blockedIds.has(u.userId)) continue;
        best = v;
        break;
      }

      if (best) {
        paired.add(u.userId);
        paired.add(best.userId);
        this.entries.delete(u.userId);
        this.entries.delete(best.userId);
        matches.push([u, best]);
      }
    }

    return matches;
  }
}
