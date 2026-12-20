-- Up Migration
-- Full schema for IUBAT Strangers (plain PostgreSQL 16; no provider-specific extensions).
-- Uses built-in gen_random_uuid() (available in PostgreSQL 13+ core).
-- Note: admins includes password_hash and required totp_secret per spec Section 25.2.

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash       text UNIQUE NOT NULL,           -- sha256 of guest backup code
  email_hash     text UNIQUE,                    -- HMAC-SHA256(lower(email), SERVER_PEPPER); NULL for guests
  is_verified    boolean NOT NULL DEFAULT false,
  verified_at    timestamptz,
  status         text NOT NULL DEFAULT 'active', -- active | banned | merged
  strikes        int  NOT NULL DEFAULT 0,
  cooldown_until timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz
);

CREATE TABLE otp_codes (
  id          bigserial PRIMARY KEY,
  email_hash  text NOT NULL,
  purpose     text NOT NULL,                     -- 'verify' | 'admin' (kept unused while email verification is off)
  code_hash   text NOT NULL,
  attempts    int  NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE friendships (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a     uuid NOT NULL REFERENCES users(id),
  user_b     uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a < user_b),                       -- always store the ordered pair
  UNIQUE (user_a, user_b)
);

CREATE TABLE messages (                          -- friends only, max 100 per friendship
  id            bigserial PRIMARY KEY,
  friendship_id uuid NOT NULL REFERENCES friendships(id) ON DELETE CASCADE,
  sender_id     uuid NOT NULL REFERENCES users(id),
  body          text NOT NULL CHECK (char_length(body) <= 1000),
  flagged       boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_friendship_id_idx ON messages (friendship_id, id DESC);

CREATE TABLE friend_reads (
  friendship_id        uuid NOT NULL REFERENCES friendships(id) ON DELETE CASCADE,
  user_id              uuid NOT NULL REFERENCES users(id),
  last_read_message_id bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (friendship_id, user_id)
);

CREATE TABLE blocks (
  blocker_id uuid NOT NULL REFERENCES users(id),
  blocked_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE reports (
  id              bigserial PRIMARY KEY,
  reporter_id     uuid NOT NULL REFERENCES users(id),
  reported_id     uuid NOT NULL REFERENCES users(id),
  context         text NOT NULL,                 -- 'stranger' | 'friend'
  reason          text NOT NULL,
  note            text,
  evidence        jsonb,                         -- last <=30 messages, only for reported chats
  evidence_source text,                          -- 'server_buffer' | 'client' | 'stored'
  status          text NOT NULL DEFAULT 'open',  -- open | actioned | dismissed
  reviewed_by     uuid,
  reviewed_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bans (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id),
  reason     text,
  until      timestamptz,                        -- NULL = permanent
  created_by uuid,                               -- admin id, NULL for automatic
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE banned_words (
  id       serial PRIMARY KEY,
  word     text NOT NULL UNIQUE,
  lang     text NOT NULL,                        -- en | bn | banglish
  severity smallint NOT NULL DEFAULT 2
);

CREATE TABLE admins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash    text UNIQUE NOT NULL,
  password_hash text NOT NULL,                   -- argon2id or bcrypt hash (spec 25.2)
  totp_secret   text NOT NULL,                   -- encrypted TOTP secret (spec 25.2)
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_audit_log (
  id         bigserial PRIMARY KEY,
  admin_id   uuid NOT NULL REFERENCES admins(id),
  action     text NOT NULL,
  target     text,
  meta       jsonb,
  ip_hash    text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE feedback (
  id         bigserial PRIMARY KEY,
  message    text NOT NULL,
  contact    text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE metrics_hourly (
  hour                timestamptz PRIMARY KEY,
  peak_online         int NOT NULL DEFAULT 0,
  chats_started       int NOT NULL DEFAULT 0,
  chats_ended         int NOT NULL DEFAULT 0,
  messages_sent       int NOT NULL DEFAULT 0,
  friend_messages     int NOT NULL DEFAULT 0,
  flagged_messages    int NOT NULL DEFAULT 0,
  new_guests          int NOT NULL DEFAULT 0,
  new_verified        int NOT NULL DEFAULT 0,
  friendships_created int NOT NULL DEFAULT 0,
  reports_filed       int NOT NULL DEFAULT 0,
  wait_ms_sum         bigint NOT NULL DEFAULT 0,
  wait_count          int NOT NULL DEFAULT 0,
  chat_ms_sum         bigint NOT NULL DEFAULT 0,
  chat_count          int NOT NULL DEFAULT 0
);

CREATE TABLE metrics_kv (
  key        text PRIMARY KEY,                   -- e.g. 'all_time_peak_online'
  value      bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE IF EXISTS metrics_kv;
DROP TABLE IF EXISTS metrics_hourly;
DROP TABLE IF EXISTS feedback;
DROP TABLE IF EXISTS admin_audit_log;
DROP TABLE IF EXISTS admins;
DROP TABLE IF EXISTS banned_words;
DROP TABLE IF EXISTS bans;
DROP TABLE IF EXISTS reports;
DROP TABLE IF EXISTS blocks;
DROP TABLE IF EXISTS friend_reads;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS friendships;
DROP TABLE IF EXISTS otp_codes;
DROP TABLE IF EXISTS users;
