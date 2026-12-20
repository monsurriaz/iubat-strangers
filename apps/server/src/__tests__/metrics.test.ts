import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { signAdminToken, type AdminStore } from '../modules/auth/admin.js';
import { MetricsCollector } from '../modules/metrics/counters.js';
import { ProfanityMatcher } from '../modules/moderation/profanity.js';

describe('MetricsCollector (counts only, no message content)', () => {
  it('tracks live peaks, chats, messages, guests, and reports and flushes to DB', async () => {
    const collector = new MetricsCollector();

    collector.recordOnlineCount(3);
    collector.recordOnlineCount(7);
    collector.recordOnlineCount(5);
    collector.incNewGuest();
    collector.incChatStarted();
    collector.incMessageSent(false);
    collector.incMessageSent(true);
    collector.incChatEnded();
    collector.incReportFiled();

    const snap = collector.getPendingSnapshot();
    expect(snap).toEqual({
      peakOnline: 7,
      allTimePeakOnline: 7,
      chatsStarted: 1,
      chatsEnded: 1,
      messagesSent: 2,
      flaggedMessages: 1,
      newGuests: 1,
      reportsFiled: 1,
    });

    const queryCalls: Array<{ sql: string; params: unknown[] }> = [];
    const fakePool = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        queryCalls.push({ sql, params });
        return { rows: [] };
      }),
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await collector.flushToDb(fakePool as any);

    expect(queryCalls).toHaveLength(2);
    expect(queryCalls[0]?.sql).toContain('INSERT INTO metrics_hourly');
    expect(queryCalls[0]?.params).toEqual([7, 1, 1, 2, 1, 1, 1]);
    expect(queryCalls[1]?.sql).toContain('INSERT INTO metrics_kv');
    expect(queryCalls[1]?.params).toEqual([7]);

    // Deltas reset after flush, allTimePeakOnline preserved
    expect(collector.getPendingSnapshot()).toEqual({
      peakOnline: 0,
      allTimePeakOnline: 7,
      chatsStarted: 0,
      chatsEnded: 0,
      messagesSent: 0,
      flaggedMessages: 0,
      newGuests: 0,
      reportsFiled: 0,
    });
  });

  it('exposes GET /admin/dashboard with admin auth only', async () => {
    const cfg = loadConfig({
      WEB_DIST_DIR: '/nonexistent-dist-path',
      JWT_SECRET: 'test-metrics-jwt-secret-123456',
      SERVER_PEPPER: 'test-metrics-pepper-123456',
    });

    const app = createApp({
      config: cfg,
      checkDb: async () => true,
      adminStore: {} as AdminStore,
      profanityMatcher: new ProfanityMatcher([]),
      getDashboardStats: async () => ({
        live: { onlineNow: 4, searchingNow: 1, inChatNow: 1 },
        totalUniqueUsers: 120,
        allTimePeakOnline: 18,
        todayPeakOnline: 9,
        totalMessagesDelivered: 450,
        messagesLast24h: 85,
        totalChatsStarted: 62,
        totalChatsEnded: 61,
        totalFlaggedMessages: 3,
        totalReportsFiled: 2,
        openReports: 1,
        activeBans: 1,
      }),
    });

    const unauth = await request(app).get('/admin/dashboard');
    expect(unauth.status).toBe(401);

    const adminToken = signAdminToken('admin-1', cfg.jwtSecret, 2);
    const res = await request(app)
      .get('/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.stats.live.onlineNow).toBe(4);
    expect(res.body.stats.totalUniqueUsers).toBe(120);
    expect(res.body.stats.totalMessagesDelivered).toBe(450);
    expect(res.body.stats.totalChatsStarted).toBe(62);
    expect(res.body.stats.allTimePeakOnline).toBe(18);
  });
});
