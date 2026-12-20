import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  DEFAULT_APP_NAME,
  FRIEND_MESSAGE_CAP,
  FRIEND_UNLOCK_MESSAGES,
  MAX_INTERESTS,
  MAX_MESSAGE_LENGTH,
  MIN_INTERESTS,
  SAVED_CHAT_MAX_PER_DAY,
  SAVED_CHAT_TTL_HOURS,
} from '@iubat-strangers/shared';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = path.resolve(currentDir, '../../..');
const rootEnvPath = path.join(defaultRepoRoot, '.env');
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly appName: string;
  readonly webOrigin: string;
  readonly trustProxy: number;

  // Database
  readonly databaseUrl: string;
  readonly databaseSsl: boolean;
  readonly databasePoolMax: number;

  // Optional cache (unused in v1)
  readonly redisUrl: string;

  // Secrets
  readonly jwtSecret: string;
  readonly serverPepper: string;
  readonly adminTotpEncryptionKey: string;

  // Feature flags
  readonly featureEmailVerification: boolean;
  readonly revealSharedDepartment: boolean;

  // Student email / OTP settings (unused while featureEmailVerification is false)
  readonly allowedStudentEmailRegex: RegExp;
  readonly smtpHost: string;
  readonly smtpPort: number;
  readonly smtpUser: string;
  readonly smtpPass: string;
  readonly mailFrom: string;
  readonly otpTtlMinutes: number;
  readonly otpMaxAttempts: number;
  readonly otpRateLimitPerEmailHour: number;
  readonly otpRateLimitPerIpHour: number;

  // Admin
  readonly adminEmails: readonly string[];
  readonly adminRequire2fa: boolean;
  readonly adminJwtTtlHours: number;
  readonly adminLoginMaxFailures: number;
  readonly adminLoginLockoutMinutes: number;

  // Bot protection
  readonly turnstileSecret: string;
  readonly turnstilePassTtlMs: number;

  // Product & chat limits
  readonly minAge: number;
  readonly userJwtTtlDays: number;
  readonly maxMessageLength: number;
  readonly friendUnlockMessages: number;
  readonly friendMessageCap: number;
  readonly savedChatTtlHours: number;
  readonly savedChatMaxPerDay: number;

  // Matching & timers (ms)
  readonly matcherTickMs: number;
  readonly matchStrictWaitMs: number;
  readonly matchSoftWaitMs: number;
  readonly minScoreStrict: number;
  readonly minScoreSoft: number;
  readonly matchMinInterests: number;
  readonly matchMaxInterests: number;
  readonly talkAgainWindowMs: number;
  readonly nextConfirmTimeoutMs: number;
  readonly typingThrottleMs: number;
  readonly typingIdleMs: number;
  readonly presenceBroadcastMs: number;
  readonly socketPingIntervalMs: number;
  readonly socketPingTimeoutMs: number;
  readonly shutdownGraceMs: number;

  // Moderation & strikes
  readonly reportBufferSize: number;
  readonly strikeCooldown1Threshold: number;
  readonly strikeCooldown1Ms: number;
  readonly strikeCooldown2Threshold: number;
  readonly strikeCooldown2Ms: number;
  readonly strikeAutoBanThreshold: number;
  readonly strikeDecayDays: number;

  // Rate limits
  readonly msgRateLimitMax: number;
  readonly msgRateLimitWindowMs: number;
  readonly queueJoinRateLimitMax: number;
  readonly queueJoinRateLimitWindowMs: number;
  readonly reportRateLimitMax: number;
  readonly reportRateLimitWindowMs: number;
  readonly restoreRateLimitMax: number;
  readonly restoreRateLimitWindowMs: number;
  readonly guestCreateRateLimitMax: number;
  readonly guestCreateRateLimitWindowMs: number;

  // Metrics rollup
  readonly metricsSampleIntervalMs: number;
  readonly metricsFlushIntervalMs: number;

  // Static web assets (served by this single process)
  readonly webDistDir: string;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return fallback;
}

function parseIntEnv(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
}

function parseNodeEnv(value: string | undefined): AppConfig['nodeEnv'] {
  if (value === 'production' || value === 'test') return value;
  return 'development';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = parseNodeEnv(env.NODE_ENV);
  const rawEmailRegex = env.ALLOWED_STUDENT_EMAIL_REGEX?.trim() || '^\\d{8}@iubat\\.edu$';
  const webDistDir = env.WEB_DIST_DIR?.trim()
    ? path.resolve(env.WEB_DIST_DIR.trim())
    : path.join(defaultRepoRoot, 'apps/web/dist');

  return {
    nodeEnv,
    port: parseIntEnv(env.PORT, 4000),
    appName: env.APP_NAME?.trim() || DEFAULT_APP_NAME,
    webOrigin: env.WEB_ORIGIN?.trim() || 'http://localhost:5173',
    trustProxy: parseIntEnv(env.TRUST_PROXY, 1),

    databaseUrl:
      env.DATABASE_URL?.trim() || 'postgres://postgres:postgres@localhost:5432/iubat_strangers',
    databaseSsl: parseBool(env.DATABASE_SSL, false),
    databasePoolMax: parseIntEnv(env.DATABASE_POOL_MAX, 5),

    redisUrl: env.REDIS_URL?.trim() || '',

    jwtSecret: env.JWT_SECRET?.trim() || 'dev-only-jwt-secret-change-in-prod',
    serverPepper: env.SERVER_PEPPER?.trim() || 'dev-only-pepper-change-in-prod',
    adminTotpEncryptionKey:
      env.ADMIN_TOTP_ENCRYPTION_KEY?.trim() || 'dev-only-totp-key-change-in-prod',

    // Per spec 25.1: email verification is OFF at launch.
    featureEmailVerification: parseBool(env.FEATURE_EMAIL_VERIFICATION, false),
    revealSharedDepartment: parseBool(env.REVEAL_SHARED_DEPARTMENT, true),

    allowedStudentEmailRegex: new RegExp(rawEmailRegex),
    smtpHost: env.SMTP_HOST?.trim() || '',
    smtpPort: parseIntEnv(env.SMTP_PORT, 587),
    smtpUser: env.SMTP_USER?.trim() || '',
    smtpPass: env.SMTP_PASS?.trim() || '',
    mailFrom: env.MAIL_FROM?.trim() || '',
    otpTtlMinutes: parseIntEnv(env.OTP_TTL_MINUTES, 10),
    otpMaxAttempts: parseIntEnv(env.OTP_MAX_ATTEMPTS, 5),
    otpRateLimitPerEmailHour: parseIntEnv(env.OTP_RATE_LIMIT_PER_EMAIL_HOUR, 3),
    otpRateLimitPerIpHour: parseIntEnv(env.OTP_RATE_LIMIT_PER_IP_HOUR, 10),

    // Per spec 25.2: ADMIN_REQUIRE_2FA is always true.
    adminEmails: parseList(env.ADMIN_EMAILS),
    adminRequire2fa: true,
    adminJwtTtlHours: parseIntEnv(env.ADMIN_JWT_TTL_HOURS, 2),
    adminLoginMaxFailures: parseIntEnv(env.ADMIN_LOGIN_MAX_FAILURES, 5),
    adminLoginLockoutMinutes: parseIntEnv(env.ADMIN_LOGIN_LOCKOUT_MINUTES, 15),

    turnstileSecret: env.TURNSTILE_SECRET?.trim() || '',
    turnstilePassTtlMs: parseIntEnv(env.TURNSTILE_PASS_TTL_MS, 600_000),

    minAge: parseIntEnv(env.MIN_AGE, 18),
    userJwtTtlDays: parseIntEnv(env.USER_JWT_TTL_DAYS, 30),
    maxMessageLength: parseIntEnv(env.MAX_MESSAGE_LENGTH, MAX_MESSAGE_LENGTH),
    friendUnlockMessages: parseIntEnv(env.FRIEND_UNLOCK_MESSAGES, FRIEND_UNLOCK_MESSAGES),
    friendMessageCap: parseIntEnv(env.FRIEND_MESSAGE_CAP, FRIEND_MESSAGE_CAP),
    savedChatTtlHours: parseIntEnv(env.SAVED_CHAT_TTL_HOURS, SAVED_CHAT_TTL_HOURS),
    savedChatMaxPerDay: parseIntEnv(env.SAVED_CHAT_MAX_PER_DAY, SAVED_CHAT_MAX_PER_DAY),

    matcherTickMs: parseIntEnv(env.MATCHER_TICK_MS, 500),
    matchStrictWaitMs: parseIntEnv(env.MATCH_STRICT_WAIT_MS, 10_000),
    matchSoftWaitMs: parseIntEnv(env.MATCH_SOFT_WAIT_MS, 20_000),
    minScoreStrict: parseIntEnv(env.MIN_SCORE_STRICT, 20),
    minScoreSoft: parseIntEnv(env.MIN_SCORE_SOFT, 10),
    matchMinInterests: parseIntEnv(env.MATCH_MIN_INTERESTS, MIN_INTERESTS),
    matchMaxInterests: parseIntEnv(env.MATCH_MAX_INTERESTS, MAX_INTERESTS),
    talkAgainWindowMs: parseIntEnv(env.TALK_AGAIN_WINDOW_MS, 60_000),
    nextConfirmTimeoutMs: parseIntEnv(env.NEXT_CONFIRM_TIMEOUT_MS, 3_000),
    typingThrottleMs: parseIntEnv(env.TYPING_THROTTLE_MS, 2_000),
    typingIdleMs: parseIntEnv(env.TYPING_IDLE_MS, 3_000),
    presenceBroadcastMs: parseIntEnv(env.PRESENCE_BROADCAST_MS, 5_000),
    socketPingIntervalMs: parseIntEnv(env.SOCKET_PING_INTERVAL_MS, 25_000),
    socketPingTimeoutMs: parseIntEnv(env.SOCKET_PING_TIMEOUT_MS, 20_000),
    shutdownGraceMs: parseIntEnv(env.SHUTDOWN_GRACE_MS, 25_000),

    reportBufferSize: parseIntEnv(env.REPORT_BUFFER_SIZE, 30),
    strikeCooldown1Threshold: parseIntEnv(env.STRIKE_COOLDOWN_1_THRESHOLD, 3),
    strikeCooldown1Ms: parseIntEnv(env.STRIKE_COOLDOWN_1_MS, 300_000),
    strikeCooldown2Threshold: parseIntEnv(env.STRIKE_COOLDOWN_2_THRESHOLD, 6),
    strikeCooldown2Ms: parseIntEnv(env.STRIKE_COOLDOWN_2_MS, 3_600_000),
    strikeAutoBanThreshold: parseIntEnv(env.STRIKE_AUTO_BAN_THRESHOLD, 10),
    strikeDecayDays: parseIntEnv(env.STRIKE_DECAY_DAYS, 7),

    msgRateLimitMax: parseIntEnv(env.MSG_RATE_LIMIT_MAX, 5),
    msgRateLimitWindowMs: parseIntEnv(env.MSG_RATE_LIMIT_WINDOW_MS, 3_000),
    queueJoinRateLimitMax: parseIntEnv(env.QUEUE_JOIN_RATE_LIMIT_MAX, 10),
    queueJoinRateLimitWindowMs: parseIntEnv(env.QUEUE_JOIN_RATE_LIMIT_WINDOW_MS, 60_000),
    reportRateLimitMax: parseIntEnv(env.REPORT_RATE_LIMIT_MAX, 10),
    reportRateLimitWindowMs: parseIntEnv(env.REPORT_RATE_LIMIT_WINDOW_MS, 3_600_000),
    restoreRateLimitMax: parseIntEnv(env.RESTORE_RATE_LIMIT_MAX, 10),
    restoreRateLimitWindowMs: parseIntEnv(env.RESTORE_RATE_LIMIT_WINDOW_MS, 3_600_000),
    guestCreateRateLimitMax: parseIntEnv(env.GUEST_CREATE_RATE_LIMIT_MAX, 30),
    guestCreateRateLimitWindowMs: parseIntEnv(env.GUEST_CREATE_RATE_LIMIT_WINDOW_MS, 3_600_000),

    metricsSampleIntervalMs: parseIntEnv(env.METRICS_SAMPLE_INTERVAL_MS, 10_000),
    metricsFlushIntervalMs: parseIntEnv(env.METRICS_FLUSH_INTERVAL_MS, 3_600_000),

    webDistDir,
  };
}

export const config: AppConfig = loadConfig();
