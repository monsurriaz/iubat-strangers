# Architectural Decisions (`DECISIONS.md`)

This file records phase-level decisions where the specification allows options or omits minor details.

## Phase 1 — Foundation, Database, Portability

1. **No `CREATE EXTENSION pgcrypto` in initial migration.**
   - Section 16 lists `CREATE EXTENSION IF NOT EXISTS pgcrypto;` to provide `gen_random_uuid()`.
   - Because Part A.2 requires plain PostgreSQL 16 without unnecessary extensions and PostgreSQL 13+ provides `gen_random_uuid()` in core, the initial migration omits `CREATE EXTENSION pgcrypto` for maximum portability across restricted Postgres hosts.

2. **`admins` table updated per Section 25.2.**
   - Added `password_hash text NOT NULL` and changed `totp_secret` to `NOT NULL` so admin login uses email + password + TOTP without sending email.
   - Added `ADMIN_TOTP_ENCRYPTION_KEY` to `.env.example` and `config.ts` to keep the TOTP encryption key configurable separately from `JWT_SECRET` and `SERVER_PEPPER`.

3. **Zero-cost overrides baked into `config.ts`.**
   - `FEATURE_EMAIL_VERIFICATION` defaults to `false` (Section 25.1).
   - `ADMIN_REQUIRE_2FA` is always `true` in `loadConfig()` regardless of env var (Section 25.2).
   - `MatchFoundPayload` in `@iubat-strangers/shared` omits `partner.verified` while email verification is off (Section 25.1).

4. **Module system & build tooling.**
   - Uses native ESM (`"type": "module"`) across all workspaces (`packages/shared`, `apps/server`, `apps/web`) with TypeScript strict mode (`strict: true`, `noUncheckedIndexedAccess: true`).
   - `apps/server` and `packages/shared` compile with `module: NodeNext`; `apps/web` builds with Vite (`moduleResolution: Bundler`).
   - Migrations are run via `apps/server/scripts/run-migrate.mjs` wrapping `node-pg-migrate` so `.env` loading and `DATABASE_SSL=true` handling work consistently across environments.

5. **Single-service hosting and `npm run db:dump` / `db:restore`.**
   - `apps/server/src/app.ts` serves `apps/web/dist` (with SPA fallback excluding API and `/socket.io` paths) when present.
   - `scripts/db-dump.mjs` and `scripts/db-restore.mjs` wrap standard `pg_dump` (`--no-owner --no-acl --clean --if-exists --format=plain`) and `psql` (`--set ON_ERROR_STOP=1 --single-transaction`) with no shell interpolation.
   - No hosting provider names appear anywhere in code, config, or scripts outside `docs/DEPLOY.md`.

6. **Docker Compose & Dockerfile.**
   - A multi-stage `Dockerfile` provides a `dev` stage (used by `docker-compose.yml` to isolate container `node_modules` from host `node_modules`) and a default final `production` stage matching `Procfile` (`node apps/server/dist/index.js`).
   - `Dockerfile` uses `npm install` rather than `npm ci` until a committed `package-lock.json` is generated and verified across environments; `package-lock.json` will be committed during Phase 1 verification so `npm ci` can be used if preferred later.

7. **Neutral logo placeholder & placeholder theme tokens.**
   - Per Part A.1 rule 4, `apps/web/src/App.tsx` renders a neutral green circle placeholder instead of inventing or redrawing the IUBAT logo.
   - Basic theme tokens in `apps/web/src/theme/tokens.ts` are placeholders pending Phase 5 polish and official color verification.

## Phase 2 — Guest Identity and Sessions (No Email)

1. **Zero-dependency HS256 JWT implementation.**
   - Implemented RFC 7519 HS256 signing/verification directly with Node's `node:crypto` (`createHmac` + `timingSafeEqual`) in `apps/server/src/modules/auth/session.ts` with strict `alg === "HS256"` and `typ === "user"` validation (30-day TTL).
   - Avoids adding an extra JWT dependency while remaining immune to algorithm confusion and `alg: none` attacks.

2. **Backup code normalization and hashing.**
   - Generated using `crypto.randomInt` from the unambiguous 29-character alphabet (`23456789ABCDEFGHJKMNPQRSTUVWXYZ`, excluding `0`, `O`, `1`, `I`, `L`), formatted as `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`.
   - `normalizeBackupCode()` trims, uppercases, and strips hyphens/spaces before hashing with `sha256`, so restore works whether the user pastes with or without dashes.
   - Only `sha256(normalizedCode)` is stored in `users.key_hash`. Plaintext backup codes, session tokens, and raw IPs are never logged.

3. **In-memory IP rate limiting.**
   - `POST /auth/restore` enforces `RESTORE_RATE_LIMIT_MAX` (`10`) per `RESTORE_RATE_LIMIT_WINDOW_MS` (`3600000` ms = 1 h) per hashed IP (`HMAC-SHA256(ip, SERVER_PEPPER)`).
   - `POST /auth/guest` enforces `GUEST_CREATE_RATE_LIMIT_MAX` (`30`) per `GUEST_CREATE_RATE_LIMIT_WINDOW_MS` (`3600000` ms = 1 h) per hashed IP to prevent bulk guest creation.

4. **Real IUBAT logo path & sampled brand colors.**
   - The real logo file is currently located at `apps/web/src/Iubat-logo.png` (336×295 indexed-color PNG with transparent background) rather than `apps/web/src/assets/`. Imported directly from `./Iubat-logo.png` without moving, altering, or redrawing it.
   - Because the PNG contains black lettering (`B`, `A`) and black drop shadows, it is displayed inside a subtle white rounded container on the dark theme to preserve legibility.
   - Exact dominant colors sampled from the PNG palette:
     - Green (`U`): **`#008100`** (5,376 px; cluster avg `#057F06`; contrast vs `#FFFFFF` = 5.07:1, passes WCAG AA).
     - Red (`I`): **`#FF0001`** (2,388 px; cluster avg `#F50405`). Note: the logo uses **bright red**, not maroon.
     - Yellow (`T`): cluster avg `#FBFB0C` (recorded for reference; unused in UI).
   - Proposed theme tokens in `apps/web/src/theme/tokens.ts` (awaiting product-owner confirmation):
     - `brand.primary`: **`#008100`** (exact logo green)
     - `brand.primaryText`: **`#3FC24A`** (lighter green tint for small text on dark backgrounds; 8.14:1 vs `#08130C`)
     - `brand.accent`: **`#9B111E`** (deep maroon-crimson derived from the logo's red hue; 8.42:1 vs `#FFFFFF`; alternative `#7A1F2B` gives 10.20:1 vs `#FFFFFF`).

5. **Email verification stays strictly off.**
   - Per Section 25.1, no `/auth/otp/*` endpoints, verify modals, or Verified badges were built. `GET /me` returns `isVerified: false` while `FEATURE_EMAIL_VERIFICATION=false`.

6. **Reference screenshots noted.**
   - `Reference-log/` contains 10 UI reference screenshots to be matched starting in Phase 3 (excluding the sponsor block and region selector).

## Phase 3 — Core Stranger Chat (Random Matching)

1. **Random matching queue (Phase 3 scope).**
   - `MatchQueue` in `apps/server/src/modules/matching/queue.ts` runs synchronously on a `500` ms tick (`MATCHER_TICK_MS`), pairing oldest waiting users first while enforcing hard constraints (no self-match, no blocked pairs in either direction). Interest/department scoring and relaxation will be added in Phase 7.
2. **Turnstile in development vs production.**
   - `TurnstileWidget` uses Cloudflare's published always-pass test site key (`1x00000000000000000000AA`) when `VITE_TURNSTILE_SITE_KEY` is unset, and `createTurnstileVerifier()` uses Cloudflare's always-pass test secret (`1x0000000000000000000000000000000AA`) in `NODE_ENV=development` when `TURNSTILE_SECRET` is unset. Passes are cached per `userId` for `TURNSTILE_PASS_TTL_MS` (10 minutes) so Next/New chat do not re-challenge.
3. **Kebab menu stubs & Block endpoint.**
   - Per Phase 3, Report and Save message in the kebab menu show informational toasts (implemented in Phases 4 and 9), while End chat, Block (`POST /blocks { roomId }`), and Dark toggle are fully functional.
4. **Online count & privacy.**
   - `GET /stats/online` is cached for `PRESENCE_BROADCAST_MS` (5 s), and Socket.IO broadcasts `presence:count` on connect and every 5 s. Stranger-chat message bodies exist only in React state and transiently in server RAM during relay, and are never persisted or logged.

## Phase 4 — Safety: Word Filter, Report, Block, Abuse Controls

1. **Seed banned-word list.**
   - `apps/server/data/banned_words.seed.json` ships only a tiny, harmless 5-word test list across `en`, `bn`, and `banglish` (`severity` 1–3) per Part A.3. `loadOrSeedBannedWords()` populates `banned_words` on startup if empty and can be reloaded in memory.
2. **Profanity normalization & substring rule.**
   - `normalizeForProfanity()` applies Unicode NFKC, lowercasing, zero-width stripping, leetspeak mapping, separator removal (including single-letter spacing like `b a d w o r d` and `b.a.d.w.o.r.d`), and repeat collapsing (both max-1 and max-2).
   - Severity 1 and 2 match whole normalized tokens only (preventing false positives on harmless words like `class` or `pass`); severity 3 also matches substrings.
3. **Strikes, auto-ban, and report evidence.**
   - Severity `>= 2` increments `users.strikes` and applies cooldowns (`3` → 5 min, `6` → 1 h + automatic `open` report, `10` → 24 h automatic temporary ban pending admin review).
   - Per-room RAM ring buffer (`RoomRamBuffer`, max `30` messages) is kept only in memory and snapshots into `recentRooms` for the 60 s grace window so `POST /reports` can still attach `evidence_source = 'server_buffer'` right after a partner leaves.
   - If the room is already gone, `POST /reports` falls back to `clientSnapshot` with `evidence_source = 'client'`.

## Phase 5 — Minimal Admin, Static Pages, IUBAT Theme, Updates Page

1. **Admin auth without email (spec 25.2).**
   - `npm run admin:add -- you@example.com` generates a 20-char random password (scrypt-hashed) and a 20-byte Base32 TOTP secret (encrypted at rest with AES-256-GCM using `ADMIN_TOTP_ENCRYPTION_KEY`), upserts into `admins`, and prints the password + terminal QR code once.
   - `POST /admin/login { email, password, totp }` checks `ADMIN_EMAILS` allowlist, scrypt password, and RFC 6238 TOTP (±1 step). Every failure returns the identical `Invalid credentials.` error; 5 failures in 15 minutes lock out that IP/email.
   - Admin JWT uses `typ: 'admin'` and `aud: 'admin'` (2-hour TTL), completely separate from student sessions.
2. **Static pages (DRAFT per Part A.3).**
   - `About`, `Help` (linking to `https://iubat.edu/student-counseling/`), `Terms`, and `Privacy` are **DRAFT** copy written to match the exact current behavior (no stranger-chat storage, up to 30 messages buffered in RAM for reports, guest SHA-256 backup code hash, HMAC-SHA256 hashed IPs, Turnstile).
3. **IUBAT varsity polish.**
   - Added `Roboto Slab` + `Inter` fonts in `apps/web/index.html` and the green (`#008100`) + maroon (`#9B111E`) `PennantBar` on the Home card, static page cards, and Chat header.
4. **Basic admin Overview metrics pulled forward into Release 1.**
   - Per product-owner request, added `MetricsCollector` (`apps/server/src/modules/metrics/counters.ts`), `GET /admin/dashboard`, and an **Overview** tab in `/admin` showing live counts (`onlineNow`, `searchingNow`, `inChatNow`) and cumulative/all-time counts (`totalUniqueUsers`, `allTimePeakOnline`, `todayPeakOnline`, `totalMessagesDelivered`, `messagesLast24h`, `totalChatsStarted`, `totalChatsEnded`, `totalFlaggedMessages`, `openReports`, `totalReportsFiled`, `activeBans`).
   - Counters flush hourly and on `SIGTERM` into `metrics_hourly` and `metrics_kv` and never contain message content. Recharts graphs and the Feedback inbox remain in Phase 10 (Release 7).
