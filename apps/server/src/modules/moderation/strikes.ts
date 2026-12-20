import type pg from 'pg';
import type { AppConfig } from '../../config.js';
import type { BufferedMessage } from '../rooms/ramBuffer.js';

export interface UserModerationStatus {
  banned: boolean;
  banReason?: string | null;
  banUntil?: string | null;
  cooldownUntil?: string | null;
}

export interface StrikeResult {
  strikes: number;
  cooldownUntil: string | null;
  autoBanned: boolean;
  autoReportCreated: boolean;
}

export interface ModerationStore {
  getUserStatus(userId: string, nowMs?: number): Promise<UserModerationStatus>;
  recordOffensiveStrike(
    userId: string,
    evidence: BufferedMessage[],
    nowMs?: number,
  ): Promise<StrikeResult>;
}

export function createPgModerationStore(db: pg.Pool, config: AppConfig): ModerationStore {
  return {
    async getUserStatus(userId: string, nowMs = Date.now()) {
      const nowIso = new Date(nowMs).toISOString();

      const banRes = await db.query<{ reason: string | null; until: string | null }>(
        `SELECT reason, until::text
         FROM bans
         WHERE user_id = $1
           AND revoked_at IS NULL
           AND (until IS NULL OR until > $2::timestamptz)
         ORDER BY created_at DESC
         LIMIT 1`,
        [userId, nowIso],
      );

      if (banRes.rows[0]) {
        return {
          banned: true,
          banReason: banRes.rows[0].reason,
          banUntil: banRes.rows[0].until,
        };
      }

      const userRes = await db.query<{ status: string; cooldown_until: string | null }>(
        `SELECT status, cooldown_until::text
         FROM users
         WHERE id = $1
         LIMIT 1`,
        [userId],
      );

      const user = userRes.rows[0];
      if (!user) {
        return { banned: false };
      }

      if (user.status === 'banned') {
        return { banned: true, banReason: 'Account banned.' };
      }

      if (user.cooldown_until && new Date(user.cooldown_until).getTime() > nowMs) {
        return { banned: false, cooldownUntil: user.cooldown_until };
      }

      return { banned: false };
    },

    async recordOffensiveStrike(userId: string, evidence: BufferedMessage[], nowMs = Date.now()) {
      const updated = await db.query<{ strikes: number }>(
        `UPDATE users
         SET strikes = strikes + 1
         WHERE id = $1
         RETURNING strikes`,
        [userId],
      );

      const strikes = updated.rows[0]?.strikes ?? 1;
      let cooldownUntil: string | null = null;
      let autoBanned = false;
      let autoReportCreated = false;

      if (strikes >= config.strikeAutoBanThreshold) {
        autoBanned = true;
        // Temporary 24h auto-ban pending admin review (spec 13.3)
        const untilIso = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
        await db.query(
          `INSERT INTO bans (user_id, reason, until, created_by)
           VALUES ($1, $2, $3::timestamptz, NULL)`,
          [
            userId,
            'Automatic temporary ban pending admin review (strike threshold reached).',
            untilIso,
          ],
        );
        await db.query(`UPDATE users SET status = 'banned' WHERE id = $1`, [userId]);
      } else if (strikes >= config.strikeCooldown2Threshold) {
        cooldownUntil = new Date(nowMs + config.strikeCooldown2Ms).toISOString();
        await db.query(`UPDATE users SET cooldown_until = $2::timestamptz WHERE id = $1`, [
          userId,
          cooldownUntil,
        ]);

        // Auto-report to admins on reaching second cooldown threshold (spec 13.3)
        autoReportCreated = true;
        await db.query(
          `INSERT INTO reports (reporter_id, reported_id, context, reason, note, evidence, evidence_source, status)
           VALUES ($1, $1, 'stranger', 'Auto-flagged: repeated offensive language', $2, $3::jsonb, 'server_buffer', 'open')`,
          [
            userId,
            `Automatic report triggered at ${strikes} strikes.`,
            JSON.stringify(evidence.slice(-config.reportBufferSize)),
          ],
        );
      } else if (strikes >= config.strikeCooldown1Threshold) {
        cooldownUntil = new Date(nowMs + config.strikeCooldown1Ms).toISOString();
        await db.query(`UPDATE users SET cooldown_until = $2::timestamptz WHERE id = $1`, [
          userId,
          cooldownUntil,
        ]);
      }

      return {
        strikes,
        cooldownUntil,
        autoBanned,
        autoReportCreated,
      };
    },
  };
}

export function createInMemoryModerationStore(config: AppConfig): ModerationStore {
  const strikesByUser = new Map<string, number>();
  const cooldownByUser = new Map<string, number>();
  const bannedUsers = new Map<string, { reason: string; until: number | null }>();

  return {
    async getUserStatus(userId: string, nowMs = Date.now()) {
      const ban = bannedUsers.get(userId);
      if (ban && (ban.until === null || ban.until > nowMs)) {
        return {
          banned: true,
          banReason: ban.reason,
          banUntil: ban.until ? new Date(ban.until).toISOString() : null,
        };
      }
      const cd = cooldownByUser.get(userId);
      if (cd && cd > nowMs) {
        return {
          banned: false,
          cooldownUntil: new Date(cd).toISOString(),
        };
      }
      return { banned: false };
    },

    async recordOffensiveStrike(userId: string, _evidence: BufferedMessage[], nowMs = Date.now()) {
      const strikes = (strikesByUser.get(userId) ?? 0) + 1;
      strikesByUser.set(userId, strikes);

      let cooldownUntil: string | null = null;
      let autoBanned = false;
      let autoReportCreated = false;

      if (strikes >= config.strikeAutoBanThreshold) {
        autoBanned = true;
        bannedUsers.set(userId, {
          reason: 'Automatic temporary ban pending admin review.',
          until: nowMs + 24 * 60 * 60 * 1000,
        });
      } else if (strikes >= config.strikeCooldown2Threshold) {
        const until = nowMs + config.strikeCooldown2Ms;
        cooldownByUser.set(userId, until);
        cooldownUntil = new Date(until).toISOString();
        autoReportCreated = true;
      } else if (strikes >= config.strikeCooldown1Threshold) {
        const until = nowMs + config.strikeCooldown1Ms;
        cooldownByUser.set(userId, until);
        cooldownUntil = new Date(until).toISOString();
      }

      return { strikes, cooldownUntil, autoBanned, autoReportCreated };
    },
  };
}
