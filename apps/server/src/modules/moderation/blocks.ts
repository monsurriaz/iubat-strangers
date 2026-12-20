import type pg from 'pg';

export interface BlockStore {
  addBlock(blockerId: string, blockedId: string): Promise<void>;
  getBlockedIds(userId: string): Promise<Set<string>>;
  isBlocked(userA: string, userB: string): Promise<boolean>;
}

export function createPgBlockStore(db: pg.Pool): BlockStore {
  return {
    async addBlock(blockerId: string, blockedId: string) {
      if (blockerId === blockedId) return;
      await db.query(
        `INSERT INTO blocks (blocker_id, blocked_id)
         VALUES ($1, $2)
         ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
        [blockerId, blockedId],
      );
    },

    async getBlockedIds(userId: string) {
      const result = await db.query<{ other_id: string }>(
        `SELECT blocked_id AS other_id FROM blocks WHERE blocker_id = $1
         UNION
         SELECT blocker_id AS other_id FROM blocks WHERE blocked_id = $1`,
        [userId],
      );
      return new Set(result.rows.map((row) => row.other_id));
    },

    async isBlocked(userA: string, userB: string) {
      const result = await db.query(
        `SELECT 1 FROM blocks
         WHERE (blocker_id = $1 AND blocked_id = $2)
            OR (blocker_id = $2 AND blocked_id = $1)
         LIMIT 1`,
        [userA, userB],
      );
      return result.rows.length > 0;
    },
  };
}

export function createInMemoryBlockStore(): BlockStore {
  const pairs = new Set<string>();
  const key = (a: string, b: string) => `${a}:${b}`;

  return {
    async addBlock(blockerId: string, blockedId: string) {
      if (blockerId === blockedId) return;
      pairs.add(key(blockerId, blockedId));
    },

    async getBlockedIds(userId: string) {
      const result = new Set<string>();
      for (const entry of pairs) {
        const [a, b] = entry.split(':');
        if (a === userId && b) result.add(b);
        if (b === userId && a) result.add(a);
      }
      return result;
    },

    async isBlocked(userA: string, userB: string) {
      return pairs.has(key(userA, userB)) || pairs.has(key(userB, userA));
    },
  };
}
