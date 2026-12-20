import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';

describe('loadConfig', () => {
  it('applies safe defaults matching the specification', () => {
    const cfg = loadConfig({});
    expect(cfg.port).toBe(4000);
    expect(cfg.databaseSsl).toBe(false);
    expect(cfg.featureEmailVerification).toBe(false);
    expect(cfg.adminRequire2fa).toBe(true);
    expect(cfg.socketPingIntervalMs).toBe(25_000);
    expect(cfg.minAge).toBe(18);
    expect(cfg.friendUnlockMessages).toBe(10);
    expect(cfg.friendMessageCap).toBe(100);
    expect(cfg.maxMessageLength).toBe(1000);
    expect(cfg.reportBufferSize).toBe(30);
    expect(cfg.trustProxy).toBe(1);
    expect(cfg.revealSharedDepartment).toBe(true);
  });

  it('overrides limits, flags, and database SSL from env vars', () => {
    const cfg = loadConfig({
      PORT: '8080',
      DATABASE_SSL: 'true',
      DATABASE_POOL_MAX: '8',
      WEB_ORIGIN: 'https://example.edu',
      ADMIN_EMAILS: 'One@Example.com, two@example.com ',
      FEATURE_EMAIL_VERIFICATION: 'false',
      ADMIN_REQUIRE_2FA: 'false', // spec 25.2 forces true
      MATCHER_TICK_MS: '750',
      TALK_AGAIN_WINDOW_MS: '45000',
      SOCKET_PING_INTERVAL_MS: '20000',
    });

    expect(cfg.port).toBe(8080);
    expect(cfg.databaseSsl).toBe(true);
    expect(cfg.databasePoolMax).toBe(8);
    expect(cfg.webOrigin).toBe('https://example.edu');
    expect(cfg.adminEmails).toEqual(['one@example.com', 'two@example.com']);
    expect(cfg.featureEmailVerification).toBe(false);
    expect(cfg.adminRequire2fa).toBe(true);
    expect(cfg.matcherTickMs).toBe(750);
    expect(cfg.talkAgainWindowMs).toBe(45_000);
    expect(cfg.socketPingIntervalMs).toBe(20_000);
  });
});
