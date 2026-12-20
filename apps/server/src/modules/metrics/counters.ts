import type pg from 'pg';
import { logger } from '../../logger.js';

export interface LiveMetricsState {
  onlineNow: number;
  searchingNow: number;
  inChatNow: number;
}

export interface AdminDashboardStats {
  live: LiveMetricsState;
  totalUniqueUsers: number;
  allTimePeakOnline: number;
  todayPeakOnline: number;
  totalMessagesDelivered: number;
  messagesLast24h: number;
  totalChatsStarted: number;
  totalChatsEnded: number;
  totalFlaggedMessages: number;
  totalReportsFiled: number;
  openReports: number;
  activeBans: number;
}

interface PendingDeltas {
  peakOnline: number;
  chatsStarted: number;
  chatsEnded: number;
  messagesSent: number;
  flaggedMessages: number;
  newGuests: number;
  reportsFiled: number;
}

function emptyDeltas(): PendingDeltas {
  return {
    peakOnline: 0,
    chatsStarted: 0,
    chatsEnded: 0,
    messagesSent: 0,
    flaggedMessages: 0,
    newGuests: 0,
    reportsFiled: 0,
  };
}

/**
 * In-memory counter collector (counts only, never message bodies).
 * Flushes hourly and on SIGTERM to `metrics_hourly` and `metrics_kv`.
 */
export class MetricsCollector {
  private deltas: PendingDeltas = emptyDeltas();
  private allTimePeakOnline = 0;

  async initFromDb(db: pg.Pool): Promise<void> {
    try {
      const res = await db.query<{ value: string }>(
        `SELECT value::text AS value FROM metrics_kv WHERE key = 'all_time_peak_online' LIMIT 1`,
      );
      const val = Number.parseInt(res.rows[0]?.value ?? '0', 10);
      if (Number.isFinite(val) && val > this.allTimePeakOnline) {
        this.allTimePeakOnline = val;
      }
    } catch (err) {
      logger.warn('metrics.init_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  recordOnlineCount(online: number): void {
    if (online > this.deltas.peakOnline) {
      this.deltas.peakOnline = online;
    }
    if (online > this.allTimePeakOnline) {
      this.allTimePeakOnline = online;
    }
  }

  incChatStarted(): void {
    this.deltas.chatsStarted += 1;
  }

  incChatEnded(): void {
    this.deltas.chatsEnded += 1;
  }

  incMessageSent(flagged: boolean): void {
    this.deltas.messagesSent += 1;
    if (flagged) {
      this.deltas.flaggedMessages += 1;
    }
  }

  incNewGuest(): void {
    this.deltas.newGuests += 1;
  }

  incReportFiled(): void {
    this.deltas.reportsFiled += 1;
  }

  getPendingSnapshot(): PendingDeltas & { allTimePeakOnline: number } {
    return {
      ...this.deltas,
      allTimePeakOnline: this.allTimePeakOnline,
    };
  }

  async flushToDb(db: pg.Pool): Promise<void> {
    const snap = this.deltas;
    this.deltas = emptyDeltas();

    try {
      await db.query(
        `INSERT INTO metrics_hourly (
           hour, peak_online, chats_started, chats_ended, messages_sent,
           flagged_messages, new_guests, reports_filed
         )
         VALUES (
           date_trunc('hour', now()), $1, $2, $3, $4, $5, $6, $7
         )
         ON CONFLICT (hour) DO UPDATE SET
           peak_online      = GREATEST(metrics_hourly.peak_online, EXCLUDED.peak_online),
           chats_started    = metrics_hourly.chats_started + EXCLUDED.chats_started,
           chats_ended      = metrics_hourly.chats_ended + EXCLUDED.chats_ended,
           messages_sent    = metrics_hourly.messages_sent + EXCLUDED.messages_sent,
           flagged_messages = metrics_hourly.flagged_messages + EXCLUDED.flagged_messages,
           new_guests       = metrics_hourly.new_guests + EXCLUDED.new_guests,
           reports_filed    = metrics_hourly.reports_filed + EXCLUDED.reports_filed`,
        [
          snap.peakOnline,
          snap.chatsStarted,
          snap.chatsEnded,
          snap.messagesSent,
          snap.flaggedMessages,
          snap.newGuests,
          snap.reportsFiled,
        ],
      );

      await db.query(
        `INSERT INTO metrics_kv (key, value, updated_at)
         VALUES ('all_time_peak_online', $1, now())
         ON CONFLICT (key) DO UPDATE SET
           value = GREATEST(metrics_kv.value, EXCLUDED.value),
           updated_at = now()`,
        [this.allTimePeakOnline],
      );
    } catch (err) {
      // Restore deltas so a transient DB error doesn't drop counts
      this.deltas.peakOnline = Math.max(this.deltas.peakOnline, snap.peakOnline);
      this.deltas.chatsStarted += snap.chatsStarted;
      this.deltas.chatsEnded += snap.chatsEnded;
      this.deltas.messagesSent += snap.messagesSent;
      this.deltas.flaggedMessages += snap.flaggedMessages;
      this.deltas.newGuests += snap.newGuests;
      this.deltas.reportsFiled += snap.reportsFiled;
      logger.error('metrics.flush_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async getDashboardStats(db: pg.Pool, live: LiveMetricsState): Promise<AdminDashboardStats> {
    this.recordOnlineCount(live.onlineNow);

    const [totalsRes, last24Res, todayPeakRes, usersRes, reportsRes, bansRes, kvPeakRes] =
      await Promise.all([
        db.query<{
          chats_started: string;
          chats_ended: string;
          messages_total: string;
          flagged_messages: string;
        }>(
          `SELECT
             COALESCE(SUM(chats_started), 0)::text AS chats_started,
             COALESCE(SUM(chats_ended), 0)::text AS chats_ended,
             COALESCE(SUM(messages_sent + friend_messages), 0)::text AS messages_total,
             COALESCE(SUM(flagged_messages), 0)::text AS flagged_messages
           FROM metrics_hourly`,
        ),
        db.query<{ messages_24h: string }>(
          `SELECT COALESCE(SUM(messages_sent + friend_messages), 0)::text AS messages_24h
           FROM metrics_hourly
           WHERE hour >= now() - interval '24 hours'`,
        ),
        db.query<{ today_peak: string }>(
          `SELECT COALESCE(MAX(peak_online), 0)::text AS today_peak
           FROM metrics_hourly
           WHERE hour >= date_trunc('day', now())`,
        ),
        db.query<{ total_users: string }>(
          `SELECT count(*)::text AS total_users FROM users WHERE status <> 'merged'`,
        ),
        db.query<{ total_reports: string; open_reports: string }>(
          `SELECT
             count(*)::text AS total_reports,
             count(*) FILTER (WHERE status = 'open')::text AS open_reports
           FROM reports`,
        ),
        db.query<{ active_bans: string }>(
          `SELECT count(*)::text AS active_bans
           FROM bans
           WHERE revoked_at IS NULL AND (until IS NULL OR until > now())`,
        ),
        db.query<{ value: string }>(
          `SELECT value::text AS value FROM metrics_kv WHERE key = 'all_time_peak_online' LIMIT 1`,
        ),
      ]);

    const toInt = (val: string | undefined) => {
      const n = Number.parseInt(val ?? '0', 10);
      return Number.isFinite(n) ? n : 0;
    };

    const totals = totalsRes.rows[0];
    const kvPeak = toInt(kvPeakRes.rows[0]?.value);

    return {
      live,
      totalUniqueUsers: toInt(usersRes.rows[0]?.total_users),
      allTimePeakOnline: Math.max(kvPeak, this.allTimePeakOnline, live.onlineNow),
      todayPeakOnline: Math.max(
        toInt(todayPeakRes.rows[0]?.today_peak),
        this.deltas.peakOnline,
        live.onlineNow,
      ),
      totalMessagesDelivered: toInt(totals?.messages_total) + this.deltas.messagesSent,
      messagesLast24h: toInt(last24Res.rows[0]?.messages_24h) + this.deltas.messagesSent,
      totalChatsStarted: toInt(totals?.chats_started) + this.deltas.chatsStarted,
      totalChatsEnded: toInt(totals?.chats_ended) + this.deltas.chatsEnded,
      totalFlaggedMessages: toInt(totals?.flagged_messages) + this.deltas.flaggedMessages,
      totalReportsFiled: toInt(reportsRes.rows[0]?.total_reports),
      openReports: toInt(reportsRes.rows[0]?.open_reports),
      activeBans: toInt(bansRes.rows[0]?.active_bans),
    };
  }
}
