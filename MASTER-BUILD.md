# IUBAT Strangers — MASTER BUILD FILE (for Antigravity)

One file, three parts:

- **Part A — Master prompt and global rules.** Paste this into the agent once, at the start.
- **Part B — Phases.** Each phase is a separate, self-contained prompt. Paste ONE phase at a time. Do not paste the next one until the previous phase's checks pass.
- **Part C — Full specification (v5).** The reference for every detail. Phases point to its section numbers.

Product name (config value, easy to change later): **IUBAT Strangers**.
Domain: not decided yet. Never hardcode it. Everything uses `WEB_ORIGIN`.

---

# PART A — Master prompt and global rules

> You are building "IUBAT Strangers", an anonymous, text-only, random one-to-one chat web app for IUBAT students. The full specification is Part C of this file; the phases are in Part B.
> Work on ONE phase at a time. When a phase is done: run the tests, start the app, then report (1) what works, (2) what is untested, (3) how to run it. Stop. Do not begin the next phase until I say "continue".
> If Part C and a phase disagree, **Section 25 of Part C wins, then the phase text, then the rest of Part C.**

## A.1 Hard rules (never break)

1. TypeScript strict everywhere. Shared types and socket event names live in `packages/shared`.
2. **Stranger-chat message bodies are never persisted or logged**: not in Postgres, not in log files, not in analytics, not in error reports. They live only in browser memory and, briefly, in server RAM while relayed (plus the per-room RAM buffer used for report evidence, spec 13.4).
3. **Cost is $0.** No paid service, no Redis, no email sending in v1. Email verification is OFF (`FEATURE_EMAIL_VERIFICATION=false`). Admin login is email + password + authenticator-app code (spec 25.2).
4. Never invent or redraw the IUBAT logo. Use a neutral placeholder until the real files are placed in `apps/web/src/assets/`.
5. English only. No Bangla UI, no language switch. No foreign-student feature.
6. All limits, thresholds and timers are constants in `apps/server/src/config.ts`, overridable by env vars.
7. Ambiguity: choose the simplest reasonable option and write it in `DECISIONS.md`. Stop and ask only if truly blocked.
8. Small commits, clear messages. Tests for every acceptance check.

## A.2 Hosting independence (so the server can move without touching the data)

The app must run identically on a laptop, on Heroku, or on any VM. Therefore:

1. **The database is plain PostgreSQL 16 reached only through `DATABASE_URL`.** No provider-specific features, extensions or APIs. SSL is controlled by `DATABASE_SSL=true|false` (when true use `rejectUnauthorized: false`).
2. **Schema changes only through plain SQL migrations** in `apps/server/migrations/` (`node-pg-migrate`). Migrations run with one command: `npm run migrate`. Never edit an applied migration; add a new one. Migrations must be backward compatible (add first, remove later).
3. **Everything configurable through env vars** (the app reads no files outside the repo and keeps no state on disk). Follow `.env.example`.
4. **One server process serves both the API/Socket.IO and the built web app**, so deployment is a single service. Provide `npm run build` and `npm start` (production).
5. **Portability scripts** (Phase 1): `npm run db:dump` (wraps `pg_dump` into a dated `.sql` file) and `npm run db:restore -- file.sql` (wraps `psql`). Document in `docs/DEPLOY.md` how to move the database between any two Postgres hosts with these two commands.
6. Provide a `Dockerfile` (production image) AND a `Procfile` (`web: node apps/server/dist/index.js`). Both start the same thing.
7. Read `PORT` from env, `app.set("trust proxy", 1)`, Socket.IO `pingInterval` 25000 ms.
8. Handle `SIGTERM`: stop accepting new queue joins, emit `server:restarting`, flush counters to Postgres, exit.

If a future change would only work on one host, do not make it.

## A.3 What the product owner will provide (do not invent these)

- Real logo files and exact brand colors (use placeholders until then).
- The curated banned-word list (English, Bangla, Banglish). Build the loader and the editor; ship only a tiny harmless test list.
- Terms, Privacy, About and Help text (write clear drafts, mark them "DRAFT" in `DECISIONS.md`).
- Cloudflare Turnstile keys. In development use Cloudflare's published test keys.

---

# PART B — Phases

Release mapping (publish each release on `/updates`, spec 24):

| Release | Phases |
|---|---|
| Release 1 (launch) | 1, 2, 3, 4, 5 |
| Release 2 | 6 |
| Release 3 | 7 |
| Release 4 | 8 |
| Release 5 | 9 |
| Release 7 | 10 |
| Release 6 (ON HOLD) | 11 |
| Deployment | D (can be done any time after Phase 5) |

---

## PHASE 1 — Foundation, database, portability

**Read in Part C:** Sections 4, 5, 6, 16, 24.3, 24.4 (Heroku notes only), 25.4.

**Build**
- Monorepo: `packages/shared`, `apps/server`, `apps/web` (React 18 + Vite + Tailwind), lint, format, a CI script.
- `docker-compose.yml` for local development: postgres, server, web.
- SQL migrations for the **full** schema in Section 16 (unused tables stay for later phases). Add `password_hash` to `admins` per 25.2.
- `config.ts` with every constant; `.env.example` complete, including `DATABASE_SSL`, `FEATURE_EMAIL_VERIFICATION=false`.
- Health endpoint `GET /health`.
- Everything in A.2: `db:dump`, `db:restore`, `Dockerfile`, `Procfile`, `docs/DEPLOY.md`, SIGTERM handler skeleton, single-service build (server serves `apps/web/dist`).
- `DECISIONS.md`.

**Acceptance checks**
- `docker compose up` starts everything; migrations apply cleanly on an empty database.
- `/health` returns OK.
- `npm run build && npm start` serves the web app and API from one process.
- `db:dump` then `db:restore` into a fresh database reproduces the schema (test it).
- No code references any specific hosting provider except in `docs/DEPLOY.md`.

---

## PHASE 2 — Guest identity and sessions (no email)

**Read in Part C:** Sections 7.1, 13.6 (rate limits), 22, 25.1.

**Build**
- `POST /auth/guest`, `POST /auth/restore` (backup code, `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`, only sha256 stored), JWT HS256 30 days in localStorage, session helper on the client.
- Server-side rate limiting in memory.
- **Do NOT build** any OTP/email endpoints, verify UI, or Verified badge (flag is off). Keep the columns.

**Acceptance checks**
- A new browser receives a guest session; restoring with the backup code works from another browser; wrong codes are rate limited.
- Only the code hash is stored; the code is never logged (test with a log grep).

---

## PHASE 3 — Core stranger chat (random matching)

**Read in Part C:** Sections 8, 9.1 to 9.5 (use only "random pairing" for now), 18, 19.1, 19.2, 19.3, 19.8, 25.1.

**Build**
- Socket auth, `presence:count`, in-memory queue, matcher (tick every 500 ms, atomic pairing), rooms, text relay, typing indicator, Seen, "Stranger left the chat." state.
- Two-step Next button ("Sure?" then ends and re-queues). Kebab menu: End chat, Report (stub), Block (works), Save message (stub), Dark toggle.
- Home screen (live online count) and "Before you start" screen (18+ checkbox, Turnstile; test keys in dev).
- Chat header with live online count. Start-of-chat line: **"Everyone here is anonymous. Don't share personal info."**
- Basic theme tokens only (full IUBAT polish comes in Phase 5).

**Acceptance checks**
- Two browser tabs pair, chat, see typing and Seen. Leaving shows "Stranger left the chat."
- Next needs two clicks and wipes the messages. Reload clears everything.
- **Automated test:** after a chat, the database holds zero message rows and the server logs contain none of the message text.
- Online count updates live on both screens.

---

## PHASE 4 — Safety: word filter, report, block, abuse controls

**Read in Part C:** Sections 13 (all), 19.6, 22.

**Build**
- Profanity normalizer and matcher (NFKC, leetspeak, repeated letters, separators; token match), loading from the banned-words table; a tiny harmless test list only.
- On a hit: the sender gets a warning; the receiver gets the WHOLE message blurred with a warning and "tap to view".
- Personal-info nudge, strikes and cooldowns, rate limits, per-room RAM ring buffer of the last 30 messages (evidence only).
- Report sheet (reason + optional note; attaches the room buffer), block list (blocked pairs never match again).

**Acceptance checks**
- Obfuscated variants are caught; harmless substrings are not.
- Sender sees the warning; receiver sees the whole message blurred and can tap to reveal.
- Repeated flags trigger cooldowns. Blocked pairs never match. A report contains the buffered evidence.

---

## PHASE 5 — Minimal admin, static pages, IUBAT theme, Updates page → RELEASE 1

**Read in Part C:** Sections 14, 20, 24.2, 25.2, 22.

**Build**
- Admin (no public signup route): `npm run admin:add -- you@example.com` creates the admin, prints a random password and a TOTP QR code once. `POST /admin/login { email, password, totp }`, generic errors, lockout after 5 failures in 15 minutes.
- Minimal admin pages: reports list with evidence, ban and unban, banned-word list reload/editor, audit log.
- IUBAT theme from Section 20 (green + maroon placeholder + white, Roboto Slab + Inter, dark/light, dot-grid, pennant bar). Logo slot with placeholder.
- Static pages: About, Help, Terms, Privacy (accurate to actual behavior, spec 22), `/updates` page and `updates.ts` data file with the first entry.
- Playwright smoke test.

**Acceptance checks**
- A non-allowlisted email cannot reach admin; there is no admin signup route; wrong passwords or codes give the same generic error.
- Banned users cannot join the queue.
- UI matches the reference layout on mobile and desktop; Lighthouse accessibility ≥ 90.
- The privacy text matches what the code actually does.

**Release 1 is ready after this phase.** Deploy it (Phase D).

---

## PHASE 6 — Resilience and "Talk again" → RELEASE 2

**Read in Part C:** Section 10, 8.5, 18.

**Build**
- Intentional vs unexpected disconnect; "Connection lost" with a countdown; 60 s grace; **Talk again** needs both users to click; identity by userId; disabled after an intentional leave. Reconnect on `visibilitychange` and `online`.
- Client banner for `server:restarting`, and "We just updated. Tap New chat to continue." after a restart.

**Acceptance checks**
- Killing one socket shows the countdown; both pressing Talk again restores the chat; one pressing End chat or Next disables it; timeout ends the room.

---

## PHASE 7 — Interests, department, smarter matching → RELEASE 3

**Read in Part C:** Sections 9 (all), 19.2c.

**Build**
- "Match by interests" sheet (min 3, max 6) and the interest catalogue, department and batch preferences, scoring, relaxation timeline (0–10 s strict, 10–20 s soft, then anyone), hard constraints. `REVEAL_SHARED_DEPARTMENT` honored.
- Remove the Verified-only toggle (flag is off).

**Acceptance checks**
- Unit tests for scoring and relaxation; users with shared interests pair before the random fallback; blocked pairs never match.

---

## PHASE 8 — Friends and last 100 messages → RELEASE 4

**Read in Part C:** Section 11, 7.1 (backup code), 19.4, 18, 16 (friend tables).

**Build**
- Unlock after both sent 10 messages, request/accept, one permanent friendship per pair, friend chat with live delivery, multi-device rooms, unread counts, typing indicator.
- Keep only the last 100 messages per friendship: trim in the **same transaction** as the insert.
- Unfriend, block, friends panel with the **backup-code card** (no verify cards), local nicknames.

**Acceptance checks**
- Both accepting creates one friendship; the 101st message deletes the oldest; history appears on a second browser after restoring with the backup code; unread dots work.

---

## PHASE 9 — Saved chats → RELEASE 5

**Read in Part C:** Section 12, 19.5.

**Build**
- Save from the kebab menu and the ended-chat card; localStorage; 24 h expiry; 5 saves per day; badge count; saved panel; read-only viewer; "Delete all".

**Acceptance checks**
- Items vanish after 24 h (mocked clock); the 6th save in a day is refused with a clear message; nothing is sent to the server.

---

## PHASE 10 — Full admin dashboard and metrics → RELEASE 7

**Read in Part C:** Sections 15, 14.2.

**Build**
- Counters in memory, flushed hourly and on SIGTERM to `metrics_hourly` and `metrics_kv`.
- Dashboard: active strangers now, messages in the last 24 h (counts only), peak concurrent, total users since day one, charts (Recharts). Strike polish and feedback inbox.

**Acceptance checks**
- Dashboard numbers match test traffic and survive a server restart. Counters contain no message content.

---

## PHASE 11 — Email verification (ON HOLD, do not start)

Needs a free way to prove an IUBAT email (spec 25.3). Wait for explicit instructions.

---

## PHASE D — Deployment (do any time after Phase 5)

**Read in Part C:** Section 24.3, 24.4, 22 and `docs/DEPLOY.md`.

Goal: put the app online without changing any code. Only environment variables and DNS change.

**Step 1: free testing before the domain and credit arrive**
- Run the production build on the developer's laptop and expose it with a free Cloudflare Tunnel for a few friends. No code change.
- Optionally point `DATABASE_URL` at a free hosted Postgres for testing. Use plain Postgres only.

**Step 2: real hosting once the Student Pack credit is active**
- One Heroku app, one Basic dyno, Heroku Postgres Mini, config vars from `.env.example`, release-phase `npm run migrate`. Never add a second dyno or a paid add-on.
- Move any existing data with `db:dump` and `db:restore`. Because stranger chats store nothing, the database will be tiny.
- When the domain arrives: Cloudflare DNS to the host, set `WEB_ORIGIN`, add Turnstile production keys.

**Step 3: moving servers later (credit ends)**
- Same Docker image or `Procfile` on any VM, restore the database dump, change `DATABASE_URL` and DNS. No code changes.

**Acceptance checks**
- The same build works on the laptop, in Docker, and on the host using only env vars.
- A dump from one database restores cleanly into another.
- A restart or deploy shows the update banner and clients reconnect.

---

# PART C — Full specification (v5)

The text below is the complete reference. Where it says "Phase N" it refers to the old numbering; **use the phases in Part B**. Section 25 overrides earlier sections.

---

# IUBAT Campus Stranger Chat — Build Specification (v5)

Anonymous, text-only, random one-to-one chat for IUBAT students, inspired by twostrangers.bd.
This document is the single source of truth for the coding agent. Follow it phase by phase (Section 21).

---

## 0. Instructions for the coding agent

**Master prompt (paste this first):**

> You are building "IUBAT Campus Stranger Chat" exactly as described in this specification.
> Work through the phases in Section 21 in order. Complete ONE phase at a time. After each phase:
> run the tests, start the app, and report (1) what works, (2) what is untested, (3) how to run it.
> Do not start the next phase until I say "continue".
> Rules:
> 1. TypeScript strict mode everywhere. Shared types and socket event names live in `packages/shared`.
> 2. **Stranger-chat message bodies must never be persisted or logged anywhere**: not in Postgres, not in Redis, not in log files, not in analytics. They exist only in the sender/receiver browsers' JavaScript memory and, transiently, in server process RAM while being relayed (plus the per-room RAM buffer described in Section 13.4).
> 3. Use the IUBAT brand colors and logo slot described in Section 20. Never invent or redraw the IUBAT logo yourself: leave the logo slot with a neutral placeholder until the real file is dropped into `apps/web/src/assets/`.
> 4. All limits, thresholds and timers are constants in one config file (`apps/server/src/config.ts`), overridable by env vars.
> 5. If something is ambiguous, choose the simplest reasonable option, and record it in `DECISIONS.md`. Only stop to ask if you are truly blocked.
> 6. Write tests for each phase's acceptance checks. Make small commits with clear messages.
> 7. I will attach reference screenshots (twostrangers.bd). Match their layout and behavior, but with the IUBAT theme and the changes in this spec. Ignore the sponsor block and the "Worldwide / Only Bangladesh" selector.
> 8. **The project must cost $0 to run. Section 25 (zero-cost amendments) overrides any conflicting earlier section**: email verification is off at launch and admin login does not send email.

---

## 1. Product summary

- Web app (mobile-first, works on desktop) where a student presses **Start chatting** and is paired with one other online student for a text-only chat.
- **No signup required.** Every visitor is a *guest* with an automatic anonymous identity.
- **Optional IUBAT email verification** (`8digits@iubat.edu` + OTP) gives a "Verified student" badge visible to strangers, plus sync across browsers/devices and safe recovery.
- Stranger chats leave **no history**: messages exist only in browser memory and vanish on reload/leave.
- If both people agree ("stay in touch"), they become **friends**: a permanent pair with a chat history of the **last 100 messages**.
- Moderation: server-side offensive-word filter (warn sender, blur for receiver), report, block, strikes, admin panel.
- Live counters: students online on the home page and in the chat header. Admin dashboard with usage metrics.

## 2. Locked decisions

| Topic | Decision |
|---|---|
| University / campus | IUBAT, single campus |
| Identity | Guest by default; optional email verification. Admins separate (Section 14) |
| Student email format | `^\d{8}@iubat\.edu$` (8-digit ID). Never display it, never log it. Store only an HMAC hash |
| Verified badge | Shown to strangers only as "Verified student". Unverified chats start with a notice: "Unverified user. Don't share personal info." |
| Email is optional | Never force it. Show a soft, dismissible message explaining the benefits (badge, multi-device sync, recovery) |
| Friends | Permanent pair, no personal info revealed, no profile. Local nicknames stay on the device |
| Friend history | Keep only the last 100 messages per friendship in Postgres; older ones are deleted on each insert |
| Stranger chat history | None. Reload/leave/Next wipes it from the client |
| Saved chat (local) | One-way bookmark in the user's own browser (localStorage), expires after 24 h, max 5 saves per day |
| Typing indicator | Required (stranger chat and friend chat) |
| "Stranger left" state | Required |
| Online counts | Required: home page card and chat header. Real numbers only, never inflated |
| Next button | Two-step: first click turns it red with text "Sure?", second click ends the chat, wipes messages, and starts a new search |
| Kebab (three-dot) menu | End chat, Report, Block, Save message, Dark toggle |
| Profanity filter | Server-side; on a hit, warn the sender, deliver the message flagged, receiver sees the WHOLE message blurred with a warning, tap to reveal |
| Age rule | "I am 18 or older and agree to the rules, Terms and Privacy Policy" checkbox is required (min age is a config constant) |
| Coding agent | Antigravity |
| Departments | CSE, Civil, EEE, ME, English, Economics, Tourism and Hospitality Management, Nursing, Agriculture, Other (see 9.6). More can be added later |
| UI language | English only. No Bangla UI, no language switch. Every user is treated as a regular IUBAT student (same email format for all) |
| Brand | IUBAT green + maroon + white (colors unverified, see Section 20) |

## 3. Out of scope for v1

Sponsor/ads, region selector (Worldwide / Only Bangladesh), voice/video/images/files, end-to-end encryption, native apps, multiple campuses, profiles or avatars, friend online-presence, message edit/delete, push notifications.

---

## 4. Tech stack

| Layer | Choice |
|---|---|
| Language | TypeScript (strict) everywhere |
| Frontend | React 18 + Vite + Tailwind CSS, React Router, Zustand (state), `socket.io-client`, Recharts (admin charts) |
| Backend | Node.js 20+, Express, Socket.IO 4.x |
| Database | PostgreSQL 16, plain SQL migrations (`node-pg-migrate`), `pg` driver |
| Cache / state | **None in v1**: queue, counters, rate limits and OTP throttling are in server memory (single server). Redis is an optional later upgrade for running several servers |
| Email | Nodemailer (SMTP) for OTP |
| Bot protection | Cloudflare Turnstile on the "Before you start" screen |
| Tests | Vitest (unit), integration tests with `socket.io-client`, Playwright smoke test |
| Packaging | Local development: Docker Compose (postgres, server, web). Production: Heroku, one app (see Section 24) |

v1 runs a **single Node server instance** (simplest and keeps the room RAM buffer correct). Keep matching/room code behind interfaces so scaling to several instances later is possible.

## 5. Repository layout

```
campus-chat/
  docker-compose.yml
  DECISIONS.md
  .env.example
  packages/shared/src/
    events.ts            # socket event names + payload types
    types.ts
    constants.ts
  apps/server/
    migrations/          # SQL files
    src/
      index.ts  config.ts
      http/              # express routes: auth, friends, reports, admin, stats, feedback
      sockets/           # connection, queue, chat, friends handlers
      modules/
        auth/            # guest.ts otp.ts session.ts admin.ts
        matching/        # queue.ts scoring.ts
        rooms/           # strangerRoom.ts talkAgain.ts ramBuffer.ts
        friends/         # friends.ts trim100.ts unlock.ts
        moderation/      # profanity.ts normalize.ts nudges.ts strikes.ts reports.ts blocks.ts
        metrics/         # counters.ts rollup.ts
      db/                # pool.ts queries.ts
      data/              # banned_words.seed.json (structure only, see 13.1)
  apps/web/src/
    pages/               # Home, BeforeYouStart, Chat, FriendChat, Admin/*, static pages
    components/          # MessageBubble, BlurredMessage, TypingBubble, VerifiedBadge,
                         # KebabMenu, ReportSheet, FriendsPanel, SavedChatsPanel,
                         # InterestsSheet, ThemeToggle, OnlineCount, ChatEndedCard
    hooks/               # useSocket, useChat, useFriends, useSavedChats, useTheme
    lib/                 # session.ts, localSaved.ts, api.ts
    theme/               # tokens.ts, tailwind preset, global.css
```

## 6. Environment variables (`.env.example`)

```
NODE_ENV=development
PORT=4000
WEB_ORIGIN=http://localhost:5173
DATABASE_URL=postgres://...
REDIS_URL=                      # optional, unused in v1
JWT_SECRET=change-me
SERVER_PEPPER=change-me-long-random     # HMAC key for email hashes
SMTP_HOST= SMTP_PORT= SMTP_USER= SMTP_PASS= MAIL_FROM=
TURNSTILE_SECRET=
ALLOWED_STUDENT_EMAIL_REGEX=^\d{8}@iubat\.edu$
ADMIN_EMAILS=you@example.com,other@example.com   # allowlist, any domain
ADMIN_REQUIRE_2FA=false
MIN_AGE=18
FRIEND_UNLOCK_MESSAGES=10
FRIEND_MESSAGE_CAP=100
REVEAL_SHARED_DEPARTMENT=true
```

---

## 7. Identity and authentication

### 7.1 Guest identity (default)
1. On first load the client calls `POST /auth/guest`.
2. Server creates a `users` row and returns `{ userId, sessionToken, backupCode }`.
   - `backupCode`: 24 random characters from an unambiguous alphabet, shown as 6 groups of 4: `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`. Server stores only `sha256(code)` as `users.key_hash`.
   - The client keeps the code and session token in localStorage. "Show my code" reveals it.
3. `sessionToken` is a JWT (HS256, 30 days, `typ: "user"`). Sent on REST as `Authorization: Bearer` and on sockets via `auth: { token }`.
4. Restoring on another browser: `POST /auth/restore { code }` finds the user by hash and issues a new session.

### 7.2 Optional verification (IUBAT email)
1. User taps "Verify with IUBAT email" (friends panel, settings, and a dismissible hint on home).
2. `POST /auth/otp/request { email }`: validate with the student regex, lowercase, compute `email_hash = HMAC_SHA256(email, SERVER_PEPPER)`, create a 6-digit OTP (store only its hash, expires in 10 min, max 5 attempts), send by email. Rate limit: 3/hour per email, 10/hour per IP.
3. `POST /auth/otp/verify { email, code }`:
   - If `email_hash` is not linked to any user: set it on the **current** user, `is_verified = true`, `verified_at = now()`. Friends and history are kept (upgrade in place).
   - If it is already linked to a different user (verified earlier on another device): switch the session to that user, **merge** the current guest's friendships into it (re-point rows, skip duplicates and self-pairs), then mark the guest row `status = 'merged'`.
4. The same flow is used for "Log in with email" on a new device.
5. The badge shown to strangers comes only from the server's `users.is_verified`; never trust the client.

### 7.3 Soft prompt copy (never blocking)
"Verify your IUBAT email (optional): get a ✓ Verified student badge, sync friends across devices, and recover your account if you clear your browser."

---

## 8. Stranger chat behavior

### 8.1 Flow
`Home → Before you start (rules, 18+ checkbox, Turnstile, optional Match options) → SEARCHING → ACTIVE → ENDED`

- The **Start chatting** button on "Before you start" is disabled until the checkbox is ticked and Turnstile passes. When enabled and pressed, it emits `queue:join` and the screen shows a searching state ("Looking for someone…") with a Cancel button.
- Cache a Turnstile pass for 10 minutes so "New chat" and "Next" do not re-challenge.

### 8.2 Rules
- Text only, max 1000 characters, trimmed, empty ignored. Emoji allowed.
- Rate limit: 5 messages per 3 seconds per socket; excess gets `chat:warning { code: "rate_limited" }`.
- Messages have client-generated ids (`clientId`) and server ack.
- **Typing indicator:** client emits `chat:typing { isTyping: true }` at most once per 2 s while typing, and `false` after 3 s idle or on send. The partner sees an animated "typing" bubble at the bottom of the list and "typing…" under the header title.
- **Seen:** when the partner's tab is visible and the message is rendered, it emits `chat:seen`. Show a small green "Seen" under the sender's last message.
- **System lines** (centered, small, muted):
  - On match: "You're chatting with a random IUBAT student. Say hi!"
  - Then either "✓ Verified student" or "Unverified user. Don't share personal info."
- **Header:** logo mark, title "Stranger" with a status line (typing…/Connected), green dot + `N online`, kebab menu on the right.
- Messages stay on screen after the chat ends so the user can read or save them; they are cleared on Next, New chat, Home, or reload.

### 8.3 Next button (two-step confirm)
- Located at the left of the input bar (pill).
- Click 1: the button turns **red** and its text becomes **"Sure?"**. It reverts to normal after 3 seconds, or on Escape.
- Click 2 (within 3 s): emits `chat:leave { reason: "next" }`, wipes the local messages, and immediately starts searching for a new partner.
- The partner receives the intentional-leave state (8.5).

### 8.4 Kebab menu items (exactly these)
1. **End chat**: emits `chat:leave { reason: "end" }`; shows the ended card (8.5) and keeps the messages visible.
2. **Report**: opens the report sheet (13.4).
3. **Block**: blocks the partner (never matched again), ends the chat, shows a toast "Blocked".
4. **Save message**: saves this chat to local saved chats (Section 12).
5. **Dark toggle**: switches dark/light theme.

### 8.5 Ended and drop states
| Situation | What the user sees |
|---|---|
| Partner pressed End chat or Next | Red system text "Stranger left the chat." Then the ended card. **No Talk again.** |
| Partner (or you) dropped unexpectedly (network, phone sleep, tab killed) | System text "Connection lost." Ended card **with Talk again** and a 60-second countdown (Section 10) |
| You pressed End chat | Ended card, no Talk again |

**Ended card** (matches reference): 
- (conditional) **Talk again** button with the caption "Ended by mistake? Both of you must tap it within a minute."
- "Chat over. Talk to someone new?" with two buttons: **Home** and **New chat** (primary, green/brand).
- **Save chat on this phone** button.
- Input bar remains with **Next** on the left, input, and send button (disabled after the chat ends).

---

## 9. Matching

### 9.1 Inputs (all optional except what the screen requires)
Sent with `queue:join` and stored locally in the browser:
- `interests: string[]` (the "Match by interests" row opens a picker; the user must choose **at least 3 and at most 6** if they use it; catalogue in 9.6)
- `mode`: `casual | study_help | career_advice | project_partner`
- `department` (optional, one value from the fixed list in 9.6), `batch` (optional, year)
- `verifiedOnly: boolean` (default false)

The "Match by interests" row on the Before-you-start screen shows an **Add** button. It opens a sheet with interests, plus an "More options" section for mode, department, batch, and verified-only. Preferences are never revealed to the stranger, with two exceptions shown after a match: the **shared interests**, and, only when both people chose the same department (and `REVEAL_SHARED_DEPARTMENT=true`), the **shared department** ("You're both in CSE"). `verified` is shown as before.

### 9.2 Hard constraints (never relaxed)
- Not the same user; not a blocked pair (either direction); not banned or in cooldown.
- `verifiedOnly`: both sides must satisfy each other's requirement.

### 9.3 Score (soft)
`score = 10 × min(sharedInterests, 5) + 20 (same mode) + 15 (department match, when one asked for it) + 10 (batch match, when one asked for it)`

### 9.4 Relaxation timeline (by the longer waiter's wait time)
- 0–10 s: require `score ≥ MIN_SCORE_STRICT` if the user set any preferences.
- 10–20 s: `score ≥ MIN_SCORE_SOFT`.
- After 20 s: anyone who passes the hard constraints (random fallback).
- If `verifiedOnly` is on and the wait exceeds 60 s, show "Still searching… turn off Verified only to match faster."

### 9.5 Algorithm (matcher tick every 500 ms)
```
waiting = queue sorted by joinedAt (oldest first)
for each user U in waiting (not yet paired this tick):
    best = argmax score(U, V) over V in waiting, V != U, hardOk(U, V), scoreOk(U, V, wait)
    if best: atomically remove U and best from queue; create room; emit match:found to both
```
Pairing must be atomic so a user can never be matched twice. Prefer a single-process in-memory queue behind an interface, with Redis as the shared store if scaled later.

### 9.6 Catalogues: interests and departments

**Interests** (stored as stable keys; each has an emoji and an English label). The picker shows these chips, taken from the reference screenshot:

`cricket` Cricket · `football` Football · `anime` Anime · `kdrama` K-Drama · `movies_series` Movies and series · `bangla_music` Bangla bands and music · `memes` Memes · `gaming` Gaming · `coding_tech` Coding and tech · `freelancing` Freelancing · `adda` Adda and late-night chat · `food` Coffee and street food · `cha` Cha lovers · `traveling` Traveling · `photography` Photography · `fitness` Gym and fitness · `books` Books and literature · `art` Art and sketching · `debate` Debate · `business` Business · `mental_health` Mental health and ranting

Campus additions (editable, in the same list): `study_help` Exam and study help · `career` Career and internships · `campus_life` Campus life and clubs · `robotics` Robotics and electronics · `agri_nature` Farming and nature

Rules: minimum 3, maximum 6 selected. The list is a single config file (`packages/shared/src/interests.ts`) so it can be changed without touching the matcher. For the "Mental health and ranting" chip, the Help page must link to IUBAT's student counselling page (https://iubat.edu/student-counseling/) with a short, kind note that the chat is peer-to-peer and not professional support.

**Departments** (single select, optional; keys and labels):

| Key | Label |
|---|---|
| `cse` | CSE (Computer Science and Engineering) |
| `civil` | Civil Engineering |
| `eee` | EEE (Electrical and Electronic Engineering) |
| `me` | ME (Mechanical Engineering) |
| `english` | English |
| `economics` | Economics |
| `thm` | Tourism and Hospitality Management |
| `nursing` | Nursing |
| `agriculture` | Agriculture |
| `other` | Other / not listed |

The department field replaces the "University" field of the reference screenshot. Copy: "Not set (other, graduated or prefer not to say)" with a **Clear** link. Helper text: "Your department is shown only to someone from the same one."

**UI language:** English only. All user-facing strings are plain English constants; there is no translation layer and no language switch. (Students may still chat in Bangla or Banglish, so the profanity filter in 13.1 keeps covering both.) Departments can be extended later by adding entries to the list above.

---

## 10. Connection resilience and "Talk again"

- Distinguish **intentional** exits (`chat:leave`) from **unexpected** disconnects (`transport close`, `ping timeout`).
- Unexpected disconnect → room state `BROKEN` for **60 seconds** (`TALK_AGAIN_WINDOW_MS`). Both users get `chat:broken { expiresAt }` (the connected one immediately; the dropped one when it reconnects).
- Server keeps `{ roomId, users: [userIdA, userIdB], votes: Set<userId>, timer }`. Identity is by `userId` from the session token, **not** socket id, so a reconnecting client is recognized.
- Both users press **Talk again** within the window → server re-joins both sockets to the room and emits `chat:restored`; the old on-screen messages continue (they are still in each browser's memory if the tab survived; otherwise a fresh empty chat with the same person).
- Timeout → room is destroyed, both get `chat:ended { reason: "timeout" }` and the normal ended card without Talk again.
- If either side pressed End chat/Next, delete the pending record immediately; Talk again does nothing.
- Client: listen to `visibilitychange` and `online` events and reconnect/re-auth when the tab wakes up. Tune Socket.IO ping interval/timeout (config constants).

```
ACTIVE --unexpected drop--> BROKEN(60s) --both Talk again--> ACTIVE
   |                           |--timeout--> ENDED
   '--End chat / Next--------> ENDED (Talk again disabled)
```

---

## 11. Friends ("stay in touch")

### 11.1 Unlock and request
- A room tracks, **in RAM only**, how many messages each side has sent. When **both** have sent at least `FRIEND_UNLOCK_MESSAGES` (default 10), the server emits `friend:unlocked`.
- The client then shows an inline banner in the chat: "You both sent 10 messages. Stay in touch?" with a button **Stay in touch**.
- Tapping it emits `friend:request`; the requester sees "Waiting for the stranger…".
- The partner receives `friend:incoming` and sees "Stranger wants to stay in touch." with **Yes** / **Not now**.
- Both accept → server inserts a `friendships` row (ordered pair), emits `friend:added` to both, shows a toast "Added to friends". Declines give no explicit feedback to the requester (the request simply stays pending until the chat ends).
- If the chat ends before both accept, nothing is created.

### 11.2 Friends panel (people icon, top right)
Bottom sheet / modal titled **Your friends** with the count at right ("0 friends"):
- **Empty state:** "No friends yet. Start a chat. When you and the stranger have both sent 10 messages, you can ask to stay in touch. If they say yes too, they show up here and you can chat again later."
- Footnote: "Strangers you both chose to keep. Your friends are saved in this browser: use the same browser (not a private tab) to find them again. Names you give them stay on this phone."
- **List:** each friend shows the local nickname (or "Friend #xxxx"), last message preview, time, unread dot. Tap to open the friend chat.
- **For guests:** a collapsible card **"Keep your friends safe: backup code"** explaining that the code works on any phone/browser, with a **Show my code** button, a red warning box ("Never share this code with anyone, not even with us. It is like a key to this browser: anyone with it can take your friends and chat as you. Our team will never ask for it, so never send it by email or in a chat."), and an **I have a code** field (`XXXX-XXXX-XXXX-…`) with a **Use code** button.
- **For guests:** also the optional "Verify with IUBAT email" card (7.3) and "Log in with email".
- **For verified users:** a small "✓ Verified. Synced with your IUBAT email" line replaces the backup-code card (the code still works).
- **Close** button at the bottom.

### 11.3 Friend chat
- Same look as the stranger chat, header shows the friend label, kebab with Report, Block, Unfriend, Dark toggle.
- Live delivery through per-user socket rooms `user:<id>` (all of a user's devices join it). A message sent from one device appears on the user's other devices.
- Offline friend: the message waits in the database and shows when they next open the app; unread counts come from `friend_reads`.
- Typing indicator and Seen work here too (`friend:typing`, `friend:read`).
- Small notice: "Only the last 100 messages are kept."
- Messages pass through the same profanity filter (flagged + blur) and rate limit.

### 11.4 Keep only 100 messages (run in the same transaction as the insert)
```sql
INSERT INTO messages (friendship_id, sender_id, body, flagged) VALUES ($1,$2,$3,$4);

DELETE FROM messages
WHERE friendship_id = $1
  AND id NOT IN (
    SELECT id FROM messages
    WHERE friendship_id = $1
    ORDER BY id DESC
    LIMIT 100
  );
```

### 11.5 Unfriend and block
- Unfriend deletes the friendship and its messages for both sides (cascade), and emits `friend:removed`.
- Block (from friend chat) also unfriends and adds a `blocks` row.

---

## 12. Saved chats (local, one-way bookmark)

- Entry points: bookmark icon (top right, with a green badge showing the count), kebab **Save message**, ended card **Save chat on this phone**.
- Stored only in `localStorage` (`savedChats`: `{ id, savedAt, expiresAt, messages[] }`). Never sent to the server.
- Rules: expires **24 hours** after saving; at most **5 saves per day** (counter shown as "1 of 5 today"); a sweep runs at app load and every minute to delete expired items.
- **Panel (bottom sheet) "Saved chats"** with "N of 5 today". Each item: title "Chat at 9:43 PM", meta "108 messages · deletes in 4 h". Tapping opens a read-only viewer.
- Footnote: "Saved only on this phone, never on our server. Each one is deleted 24 hours after you save it. A saved chat cannot reconnect you to the stranger." with links **How saving works** (modal) and **Delete all** (red).
- Flagged (blurred) messages stay blurred in saved chats.

---

## 13. Moderation and safety

### 13.1 Offensive-word filter (server-side)
Pipeline for every stranger and friend message:
1. **Normalize:** Unicode NFKC, lowercase, strip zero-width characters, map common look-alikes/leetspeak (`@→a`, `0→o`, `1→i`, `$→s`, …), collapse repeated characters (check both "collapse to 1" and "collapse to 2" variants), remove separators between single letters (`f u c k`, `f.u.c.k`, `f*ck`).
2. **Match** tokens against `banned_words` (whole-token match by default; words with `severity = 3` may also match as substrings). Cover **English, Bangla script, and Banglish** (Bangla in Latin letters, with spelling variants).
3. **Result:** a boolean `flagged` plus an internal `severity` that is never sent to clients.
4. **Behavior:**
   - Message is still delivered, with `flagged: true`.
   - **Sender** gets `chat:ack { flagged: true }` and `chat:warning { code: "offensive" }`; shown inline under the message: "Offensive language detected. Please keep it respectful."
   - **Receiver** sees the WHOLE message as a blurred bubble with "Hidden: offensive language. Tap to view." Tapping reveals it (and a small **Report** link appears).
   - Friend messages store the `flagged` flag so the blur persists in history.
5. The **word list is not included in this spec.** Create `data/banned_words.seed.json` with the structure `{ word, lang: "en"|"bn"|"banglish", severity: 1|2|3 }` and a small clearly-marked sample, and load it into the table `banned_words`. The product owner will supply/curate the real list (an open-source English list can seed the English part; Bangla/Banglish must be curated). Admins can edit the list at runtime (Section 14), with the in-memory matcher reloading on change.
6. Include unit tests for: obfuscation variants, repeated letters, mixed scripts, and harmless words that contain a banned substring (no false positive).

### 13.2 Personal-info nudge (soft)
Detect Bangladeshi phone numbers (`(?:\+?88)?01[3-9]\d{8}`), URLs, `@handles`, and keywords like whatsapp/facebook/instagram/messenger. **Do not blur**; only send the sender `chat:warning { code: "personal_info" }`: "Don't share personal info. It's against the rules."

### 13.3 Strikes and cooldowns
- `flagged` with severity ≥ 2 adds a strike to `users.strikes`.
- Thresholds (config): 3 strikes → 5-minute matching cooldown; 6 → 1 hour + auto-report to admins; 10 → automatic temporary ban pending admin review.
- During a cooldown, `queue:join` is rejected with the remaining time.
- Strikes decay: reset to half every 7 days.

### 13.4 Reports
- Report sheet reasons: Harassment or threats, Sexual content, Hate speech, Spam or selling, Asking for personal info, Bot or AI, Other (+ optional note).
- **Evidence for stranger chats:** the server keeps, **only in process RAM**, a ring buffer of the last 30 messages per active room, deleted when the room is destroyed. If a report is filed while the room (or its 60 s grace window) exists, the server attaches that buffer as `evidence` with `evidence_source = "server_buffer"`. If the room is already gone, use the reporter's client snapshot with `evidence_source = "client"` and label it unverified in the admin UI.
- Evidence is stored **only** for reported chats; everything else stays ephemeral. The Privacy text must say so.
- After reporting, offer "Block and end chat".
- Friend-chat reports attach the last 30 stored messages.

### 13.5 Blocks
- Server knows the partner's `userId` during a match, so a block stores `(blocker_id, blocked_id)`.
- Matching excludes blocked pairs in both directions.

### 13.6 Rate limits and abuse controls
- Messages: 5 per 3 s per socket. Queue joins: 10 per minute per user. Reports: 10 per hour per user. Restore attempts: 10 per hour per IP. OTP: see 7.2.
- Guests have stricter limits than verified users (config).
- Cloudflare Turnstile on the Before-you-start screen. Never log raw IPs; if needed for abuse control, store a salted hash.

---

## 14. Admin

### 14.1 Access (no public signup)
- **Admins are defined only by the server config** `ADMIN_EMAILS` (any email domain), upserted into `admins` at startup, or added via a CLI script `npm run admin:add -- you@example.com`. There is **no admin signup page** and no way to create an admin from the website.
- Login at `/admin` (not linked anywhere; the URL is *not* the protection): email → OTP. An email that is not on the allowlist gets the same generic response as a valid one (no hint that the area exists).
- Optional TOTP authenticator 2FA (`ADMIN_REQUIRE_2FA=true`).
- Admin session: separate JWT (`aud: "admin"`), 2-hour lifetime, independent of the student session.
- Every admin action is written to `admin_audit_log` (who, what, target, when, hashed IP).
- Rate-limit admin login attempts.

### 14.2 Admin pages
1. **Dashboard** (Section 15).
2. **Reports:** queue (open/actioned/dismissed), evidence viewer, actions: dismiss, warn, temp ban, permanent ban.
3. **Users and bans:** look up by user id, see strikes/bans, ban/unban. (Admins never see email addresses, only hashes/ids.)
4. **Word list:** add/edit/delete banned words, import/export JSON.
5. **Feedback inbox.**
6. **Audit log.**

---

## 15. Metrics dashboard

Only counters, never message content.

| Metric | Source |
|---|---|
| Online now / searching now / in chat now | Live socket and queue state |
| Peak concurrent online (today and all-time, with time) | Sampled every 10 s, max stored |
| Messages sent in the last 24 h (stranger + friend) | Counter per message |
| Total strangers/users since day one (guest vs verified) | Count of `users` |
| Chats started/ended, average chat length, average wait time | Counters and sums |
| Friendships created, friend messages | Counters |
| Reports filed, flagged messages, active bans, strikes issued | Counters and table counts |
| New users per day, messages per hour (charts) | Rollup table |

Implementation: increment in-memory counters on events; a job every hour writes a row to `metrics_hourly` and resets the counters, and the same flush runs on `SIGTERM` so a restart or deploy does not lose the current hour. Dashboard reads the in-memory counters (live) + `metrics_hourly` (history). Charts: online peak per hour, messages per hour, new users per day.

---

## 16. Database schema (PostgreSQL)

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash       text UNIQUE NOT NULL,           -- sha256 of guest backup code
  email_hash     text UNIQUE,                    -- HMAC-SHA256(lower(email), PEPPER); NULL for guests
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
  purpose     text NOT NULL,                 -- 'verify' | 'admin'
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
  CHECK (user_a < user_b),                   -- always store the ordered pair
  UNIQUE (user_a, user_b)
);

CREATE TABLE messages (                      -- friends only, max 100 per friendship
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
  context         text NOT NULL,             -- 'stranger' | 'friend'
  reason          text NOT NULL,
  note            text,
  evidence        jsonb,                     -- last <=30 messages, only for reported chats
  evidence_source text,                      -- 'server_buffer' | 'client' | 'stored'
  status          text NOT NULL DEFAULT 'open', -- open | actioned | dismissed
  reviewed_by     uuid,
  reviewed_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bans (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id),
  reason     text,
  until      timestamptz,                    -- NULL = permanent
  created_by uuid,                           -- admin id, NULL for automatic
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE banned_words (
  id       serial PRIMARY KEY,
  word     text NOT NULL UNIQUE,
  lang     text NOT NULL,                    -- en | bn | banglish
  severity smallint NOT NULL DEFAULT 2
);

CREATE TABLE admins (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash    text UNIQUE NOT NULL,
  totp_secret   text,                        -- encrypted, optional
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
  key        text PRIMARY KEY,               -- e.g. 'all_time_peak_online'
  value      bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

ER overview:
```
users 1—N friendships (user_a / user_b)    friendships 1—N messages
users 1—N blocks, reports, bans            friendships 1—N friend_reads
admins 1—N admin_audit_log                 otp_codes, feedback, metrics_* are standalone
```

---

## 17. REST API

```
POST /auth/guest                      -> { userId, sessionToken, backupCode }
POST /auth/restore        { code }    -> { userId, sessionToken }
POST /auth/otp/request    { email }   -> 200 (generic)
POST /auth/otp/verify     { email, code } -> { userId, sessionToken, isVerified }
GET  /me                              -> { userId, isVerified }
GET  /stats/online                    -> { online }                 (public, cached 5 s)

GET    /friends                       -> [{ friendshipId, lastMessage, lastAt, unread }]
GET    /friends/:id/messages          -> last <=100 messages
DELETE /friends/:id                   -> unfriend

POST /blocks      { roomId | friendshipId }
POST /reports     { context, roomId | friendshipId, reason, note?, clientSnapshot? }
POST /feedback    { message, contact? }

POST /admin/login/request { email }   POST /admin/login/verify { email, code, totp? }
GET  /admin/dashboard                 GET /admin/metrics?range=
GET  /admin/reports   PATCH /admin/reports/:id
GET  /admin/users/:id POST /admin/bans  DELETE /admin/bans/:id
GET/POST/DELETE /admin/words          GET /admin/feedback    GET /admin/audit
```

## 18. Socket events

Auth: `io({ auth: { token } })`. The socket connects on app load (lobby) so the online count updates live; users join the queue only on request.

**Client → Server**
```
queue:join      { turnstileToken?, interests?, mode?, department?, batch?, verifiedOnly? }
queue:leave
chat:message    { clientId, text }
chat:typing     { isTyping }
chat:seen       { upToId }
chat:leave      { reason: "end" | "next" }
chat:talk_again
friend:request
friend:respond  { accept }
friend:message  { friendshipId, clientId, text }
friend:typing   { friendshipId, isTyping }
friend:read     { friendshipId, upToMessageId }
```

**Server → Client**
```
presence:count   { online }                      // broadcast every 5 s and on connect
queue:searching  { startedAt }
match:found      { roomId, partner: { verified }, sharedInterests: string[] }
chat:message     { id, text, flagged, at }
chat:ack         { clientId, id, flagged }
chat:warning     { code: "offensive" | "personal_info" | "rate_limited" | "cooldown", message, retryAt? }
chat:typing      { isTyping }
chat:seen        { upToId }
chat:partner_left            // intentional leave
chat:broken      { expiresAt }   // unexpected drop, Talk again window
chat:restored
chat:ended       { reason: "timeout" | "left" }
friend:unlocked
friend:incoming
friend:pending
friend:added     { friendshipId }
friend:removed   { friendshipId }
friend:message   { friendshipId, message }
friend:typing    { friendshipId, isTyping }
friend:unread    { friendshipId, count }
server:restarting { inSeconds }                  // sent before a planned restart (Section 24.3)
error            { code, message }
```

Online count: never faked. Broadcast every 5 s (not on every connect/disconnect) to avoid flooding.

---

## 19. UI specification (from the reference screenshots)

General: dark by default with a subtle dot-grid background; a centered rounded card on home; a centered column for chat (max ~660 px on desktop, full width on mobile). Footer links on public pages: **About · Help · Feedback · Updates · Terms · Privacy** (static pages; Feedback posts to `/feedback`; Updates is a changelog).

**Top-right icon row (all screens except admin):** People icon (friends, with unread dot), Bookmark icon (saved chats, with a count badge), Sun/Moon icon (dark/light toggle).

### 19.1 Home
- Card with the logo mark (placeholder), small app name, headline **"Talk to one random IUBAT student."** (large, bold), subtext "Text only. No signup.", a live row: green dot + **`N` students online now**.
- Primary button **Start chatting** (full width, brand color) with a round arrow button beside it. Both do the same thing: go to Before you start.
- Optional dismissible hint: "Verify your IUBAT email for a ✓ badge and multi-device sync (optional)."
- Trust block: a pill "🔒 Zero history", three checks "No signup, no profile", "Chats are temporary", "Deleted when you leave", then the paragraph: "Stranger chats leave no history: a chat is deleted as soon as you both leave it. Only a reported chat is kept, for safety review. Friend chats keep your last 100 messages. You must be 18 or older to use this site."
- No sponsor block.

### 19.2 Before you start
- Back arrow and title "Before you start".
- Rules list with small colored tags: **AGE 18**, **RESPECT** (no harassment, threats, bullying or hate), **CLEAN** (no sexual content), **PRIVATE** (no phone numbers, links or social media), **NO ADS** (no promoting, selling or scams; nothing illegal), **HUMANS ONLY** (no bots or AI agents chatting for you), **REPORT** (report rule breakers; we review and ban them).
- Small note: "Chats are deleted when they end. Reported chats are saved so we can review them."
- **Match by interests** row (sparkle icon, "Meet people who like what you like") with an **Add** button that opens the interests/match-options sheet (9.1).
- Required checkbox: "I am **18 or older** and agree to the rules, **Terms** and **Privacy Policy**."
- Cloudflare Turnstile widget.
- **Start chatting** button: disabled until the checkbox is ticked and Turnstile succeeded; then enabled, and pressing it starts searching.
- Do **not** include the "Who do you want to meet? Worldwide / Only Bangladesh" selector.

### 19.2b Searching state
Same screen or a minimal view: animated dots, "Looking for someone…", **Cancel** button, and the live online count.

### 19.2c Match by interests sheet (from the reference screenshot)
Bottom sheet over the dimmed page with a grab handle, a title **Match by interests**, and this copy: "Pick at least 3. We look for someone who shares them. If nobody does within a few seconds, you meet anyone."
1. **DEPARTMENT (optional)** block: "Not set (other, graduated or prefer not to say)" with a **Clear** link; a searchable select of the departments in 9.6; helper text "Your department is shown only to someone from the same one."
2. **INTERESTS** block: a counter at the right, "0/6 selected · pick 3 more" (it updates live, and reads "3/6 selected" or similar once the minimum is met). Chips are rounded pills with an emoji and a label; selected chips use the brand green. When 6 are selected, the remaining chips are disabled.
3. A collapsible **More options** section (chat mode, batch, Verified only).
4. Primary button **Use these interests** (disabled until at least 3 are chosen) and a **Close** button below it.
After saving, the "Match by interests" row on Before you start shows the selected count (for example "4 interests") with an **Edit** button.

### 19.3 Chat room
- **Header pill:** logo mark; title "Stranger" (or "Stranger left" after leaving); under it a green dot + `N online`; kebab (⋮) on the right.
- **Message list:** partner bubbles left (dark surface), my bubbles right (brand color); small "Seen" under my last read message; typing bubble at the bottom; centered system lines (muted), "Stranger left the chat." in red; blurred flagged bubbles as in 13.1.
- **Ended card** (centered under the messages): Talk again (conditional) → "Chat over. Talk to someone new?" → Home | New chat → Save chat on this phone.
- **Input bar (bottom, pill container):** left **Next** button (light pill; turns red with "Sure?" on first click), center "Type a message" input, right circular send button (brand color). Enter sends; Shift+Enter inserts a new line.
- **Kebab menu popup:** End chat, Report, Block, Save message, Dark toggle.
- **Stay-in-touch banner** appears inline after both sent 10 messages.

### 19.4 Friends panel and 19.5 Saved chats panel
As described in 11.2 and Section 12 (bottom sheet on mobile, centered modal on desktop, with a **Close** button).

### 19.6 Report sheet
Reasons list + optional note + **Submit**; success toast "Thanks. We'll review it."; then "Block and end chat" option.

### 19.7 Verify email flow
Modal: email input with the format hint "Your IUBAT email: 8-digit ID @iubat.edu" → OTP input (6 digits, resend after 30 s) → success state "✓ You're verified". Error messages must be generic and never reveal whether an email exists.

### 19.8 States and accessibility
- Every async action has loading, error, and empty states.
- `aria-live="polite"` for new messages and the typing indicator; focus is trapped in sheets/modals; all controls are keyboard accessible; Escape closes sheets and cancels the "Sure?" state.
- Respect `prefers-reduced-motion` and `prefers-color-scheme` (first visit), then the user's saved choice.
- Touch targets ≥ 44 px; the input bar must stay above the mobile keyboard (use `dvh` units and `visualViewport` handling).

---

## 20. Theme: IUBAT varsity vibe

All visual values come from **one file**, `apps/web/src/theme/tokens.ts`, mapped into the Tailwind config and CSS variables, so any color or the logo can be swapped in minutes.

**What research found (iubat.edu and public brand sources):** IUBAT's school colors are **green, white and maroon**. Brandfetch lists the brand colors as green `#008102`, a soft pink `#CE8483` and black `#000000`, extracted from the logo. IUBAT publishes no official brand guideline on its website, so these hex values are **third-party and unverified**. Whoever owns the project should confirm them with an eyedropper on the official logo file (or ask the university for its brand guide) and edit `tokens.ts`. The motto is "An Environment Designed for Learning".

```ts
export const tokens = {
  brand: {
    primary: "#008102",   // IUBAT green (Brandfetch; matches the "green" school color). VERIFY against the official logo
    accent:  "#7A1F2B",   // IUBAT maroon. PLACEHOLDER hue: replace with the logo's exact maroon
    blush:   "#CE8483",   // soft tint listed by Brandfetch; optional highlight color
    danger:  "#E5484D",   // "Sure?" state, errors, left-chat text
    success: "#2FB67C",
  },
  // Derive lighter tints of primary for text and links on dark surfaces (the base green is too dark for small text there)
  dark:  { bg: "#08130C", surface: "#0F1E15", surfaceAlt: "#16291D", text: "#EAF5EE", muted: "#8DA799", border: "#1F3A2A" },
  light: { bg: "#F5F9F6", surface: "#FFFFFF", surfaceAlt: "#EAF3EC", text: "#0E1A12", muted: "#5A6F61", border: "#D3E2D8" },
  radius: { card: "28px", bubble: "18px", pill: "999px" },
  font: { display: "'Roboto Slab', serif", body: "Inter, system-ui, sans-serif" },
};
```

Contrast rule: white text on the primary green passes WCAG AA (about 5:1). Do not use the base green as small text on the dark background; use a lighter tint of it.

**Logo assets (found on iubat.edu; download them yourself, they could not be fetched into the build environment):**
- Horizontal logo with name: `https://iubat.edu/wp-content/uploads/2019/01/Iubat-Logo-with-name.png`
- Emblem: `https://iubat.edu/wp-content/uploads/2019/01/Iubat-logo-300x263.png` (a 300x263 thumbnail; try the same address without the `-300x263` suffix for the full-size file)
- Do not use the favicon (`cropped-IUBAT_30_years_glory-270x270.png`), which is the 30-years anniversary version.

Save the chosen files as `apps/web/src/assets/iubat-logo.png` and `iubat-emblem.png` (prefer an SVG if the university supplies one). Until then, show a neutral green circle placeholder in the logo slot.

Varsity touches (keep them subtle and readable):
- Slab/collegiate display font for the wordmark and home headline; Inter for chat text.
- The IUBAT emblem in the chat header and on the home card, and the horizontal logo on the About page (files from the logo assets list above).
- The **✓ Verified student** badge styled like a small letterman patch (accent color outline).
- Pennant/stripe accent (thin green + maroon bar) on the home card and top of the chat header.
- Keep the dot-grid background from the reference, tinted to the theme.
- Copy uses campus language ("IUBAT student", "Verified student").

---

## 21. Build phases and acceptance checks

**Phase 1 — Foundation.** Monorepo, Docker Compose for local development (postgres, server, web), migrations for the full schema (Section 16), shared package, config, lint/format, CI script. 
*Check:* `docker compose up` starts everything; migrations apply cleanly; a health endpoint returns OK; `.env.example` is complete.

**Phase 2 — Guest identity, sessions, optional OTP.** `/auth/guest`, `/auth/restore`, backup code format, `/auth/otp/*`, upgrade-in-place and merge, student regex, hashing, rate limits. 
*Check:* a new browser gets a guest session; restoring with the backup code works; verifying an `8digits@iubat.edu` address marks the user verified and keeps their friends; non-matching emails are rejected; OTP attempts and rate limits work; no raw email is stored or logged.

**Phase 3 — Stranger matching and chat (core).** Socket auth, lobby connection, `presence:count`, queue, matcher, rooms, text relay, typing, seen, Next (two-step), kebab menu actions (End chat, Block, Dark toggle, stubs for Report/Save), ended states, verified/unverified lines, Home and Before-you-start screens with Turnstile and the age checkbox. 
*Check:* two browser tabs pair, chat, see typing and Seen, "Stranger left the chat." works, Next needs two clicks and wipes messages, reload clears everything, and the database contains zero message rows from stranger chats (add an automated test that greps DB and logs).

**Phase 4 — Resilience.** Intentional vs unexpected disconnect, 60 s Talk again with both-click rule, identity by userId, `visibilitychange`/`online` reconnect. 
*Check:* killing one socket shows "Connection lost" with a countdown; both pressing Talk again restores; one pressing End chat/Next disables it; timeout ends the room.

**Phase 5 — Matching upgrade.** Interests sheet (min 3), mode/department/batch/verified-only, scoring, relaxation timeline, hard constraints. 
*Check:* unit tests for scoring and relaxation; users with shared interests pair before random fallback; verified-only never matches a guest; blocked pairs never match.

**Phase 6 — Profanity filter and nudges.** Normalizer, matcher, banned_words loading, flagged ack/warning, blurred bubble UI, personal-info nudge, strikes/cooldowns. 
*Check:* obfuscated variants are caught; harmless substrings are not; sender sees the warning; receiver sees the whole message blurred and can tap to reveal; repeated flags trigger cooldowns.

**Phase 7 — Friends.** Unlock at 10 messages each, request/accept flow, friendships, friend chat with live delivery and multi-device rooms, unread counts, the 100-message trim, unfriend, friends panel with backup code UI, local nicknames. 
*Check:* both accepting creates one friendship; the 101st message deletes the oldest; history appears on a second device after login; unread dots work; typing indicator works in friend chat.

**Phase 8 — Saved chats (local).** Save from kebab and ended card, 24 h expiry, 5/day limit, badge count, saved panel, read-only viewer, Delete all. 
*Check:* items disappear after 24 h (test with a mocked clock); the 6th save in a day is refused with a clear message; nothing is sent to the server.

**Phase 9 — Moderation tools, reports, admin and dashboard.** Report flow with the RAM ring buffer, blocks UI, allowlisted admin login with OTP (+ optional TOTP), audit log, reports queue, bans, word-list editor, feedback inbox, metrics counters, hourly rollup, dashboard charts. 
*Check:* a non-allowlisted email cannot reach admin; there is no admin signup route; a report includes server-buffer evidence; banned users cannot join the queue; dashboard numbers match test traffic and survive a server restart (history from `metrics_hourly`).

**Phase 10 — Theme, polish, launch.** Apply the IUBAT tokens, logo slot, dark/light, responsive and keyboard-height handling, static pages (About, Help, Updates, Terms, Privacy with accurate data-handling text), Playwright smoke test, load test with simulated sockets, Heroku production setup and deploy notes (Section 24). 
*Check:* UI matches the reference layout on mobile and desktop; Lighthouse accessibility ≥ 90; the load test holds the target concurrent sockets; privacy text matches actual behavior.

---

## 22. Security and privacy checklist

- Never log message bodies, emails, OTPs, backup codes, or tokens. Redact in error handlers.
- Store only hashes: backup code (`sha256`), email (`HMAC_SHA256` with pepper), OTP (`sha256`).
- Strict CORS to `WEB_ORIGIN`; Helmet headers; a Content Security Policy (this protects the tokens kept in localStorage from XSS); sanitize/escape all rendered text (never use `dangerouslySetInnerHTML` for messages).
- Validate every socket payload (schema validation, length limits).
- Verified status, admin status and blocks are enforced **server-side** only.
- Generic responses for OTP/admin endpoints (no account enumeration).
- Cloudflare in front for TLS/DDoS; behind it, trust proxy settings configured correctly for rate limiting.
- The Privacy page must state plainly: strangers are anonymous to each other; stranger chats are not stored; reported chats (up to the last 30 messages) are kept for review; friend chats keep the last 100 messages on the server; the server relays messages in transit; admins can review reports.
- Counters and the dashboard must contain no message content.

## 23. Open items for the product owner

1. Confirm the IUBAT brand colors (green `#008102` is third-party, the maroon is a placeholder) and obtain the logo files (Section 20).
2. The curated banned-word list (English, Bangla, Banglish).
3. Confirm the interest list and the batch range (departments are final for now; more can be added later).
4. Final Terms, Privacy, About, and Help text.
5. Cloudflare Turnstile keys and, for Release 6, a free email provider for OTP emails (domain and hosting are covered in Section 24).
6. Confirm the friend-unlock threshold (default 10 messages each, taken from the reference) and the strike thresholds in 13.3.
7. Whether "Talk again" should also be offered when a partner leaves intentionally (current spec: no, per the original requirement).
8. Claim the free domain and the Heroku student credit (Section 24.4), then send the domain name to be used in `WEB_ORIGIN`.

---

## 24. Releases, updates page, and free deployment

### 24.1 Release plan (ship in small steps, not all at once)
The phases in Section 21 are the build order. Group them into public releases like this, and publish each one on the `/updates` page. Do not wait for every feature before launching, but **Release 1 must already contain the safety basics**.

| Release | Contents | Phases / parts |
|---|---|---|
| 1 | Guest start, matching, text chat, typing, "Stranger left", two-step Next, online count, 18+ checkbox and rules, Turnstile, offensive-word blur, report and block, **minimal admin (reports list with evidence, ban and unban, word list reload)**, IUBAT theme, Terms, Privacy, Help, `/updates` page | Phase 1, 2 (guest only), 3, 6, parts of 9 and 10 |
| 2 | Talk again, reconnect handling, Seen receipts | Phase 4 |
| 3 | Match by interests and department | Phase 5 |
| 4 | Friends, backup code, last 100 messages | Phase 7 |
| 5 | Saved chats (24 hours) | Phase 8 |
| 6 | **ON HOLD (needs a free way to prove an IUBAT email, see Section 25):** optional email verification, Verified badge, multi-device login | rest of Phase 2 |
| 7 | Full admin dashboard and metrics, strikes polish | rest of Phase 9 |

Each release ends with its Section 21 acceptance checks, a rollback plan (redeploy the previous version), and one new entry on the updates page. Do not promise a daily cadence publicly; "regular updates" is enough.

### 24.2 `/updates` page
- Route `/updates`, linked from the footer ("Updates") and from a small "What's new" link on Home. No database: entries live in a typed data file, `apps/web/src/content/updates.ts`.
- Structure: `{ date, items: [{ label: "New" | "Better" | "Fix" | "Safety" | "Privacy", title, body, tip? }] }`, newest first. The newest date gets a "Latest" tag.
- Layout: a heading per date with an anchor, jump links to dates at the top, small colored label chips above each short title, a one-or-two-sentence description, and an optional "Tip:" line with practical advice. Plain, friendly tone, addressed to "you". Never mention internal details (no tokens, no thresholds, no word lists).
- Home shows a small dot on "What's new" until the user opens the page (store the last seen date in localStorage).
- Definition of done for every release: an updates entry exists for it.

### 24.3 Safe frequent deploys
Rooms live in server memory, so every restart ends all active chats. Therefore:
- Deploy at a quiet hour (for example early morning in Dhaka).
- Before a planned restart, emit `server:restarting { inSeconds: 60 }` to all clients; show a banner "Updating in 1 minute. Chats will end."
- On `SIGTERM` (Heroku gives about 30 seconds): stop accepting `queue:join`, flush counters to Postgres, tell clients, then exit.
- Clients reconnect automatically and show "We just updated. Tap New chat to continue."
- Database migrations must be backward compatible (add first, remove later) so a deploy never breaks the running version.
- Expect the platform to restart the app about once a day on its own; treat it exactly like a deploy.

### 24.4 Free production setup (GitHub Student Developer Pack)
| Need | Choice | Cost |
|---|---|---|
| Domain | Free domain from the Student Pack: Name.com (about 25 eligible extensions, first year free), or Namecheap `.me` with an SSL certificate (one year), or `.TECH` (one year) | $0 for the first year; renewal is paid at the normal price |
| DNS, TLS, DDoS protection, bot check | Cloudflare Free plan in front of the app, plus Turnstile | $0 |
| App server | **One** Heroku app, **one** Basic dyno ($7/month, does not sleep) running Node and serving the built React app from the same server | covered by the student credit |
| Database | Heroku Postgres Mini ($5/month) | covered by the student credit |
| Errors | Sentry (Student Pack). Turn off personal data and scrub request/socket payloads in `beforeSend`; never send message text | $0 |
| Uptime check | Any free uptime monitor (the Pack also lists Honeybadger for one year) | $0 |

The Heroku student credit is $13 per month for 24 months, so Basic ($7) + Postgres Mini ($5) = **$12/month**, which stays inside the credit.

Guardrails (anything above $13 a month is billed to the card):
- Never run more than **one dyno**. Never add paid add-ons. Do not add Redis (a Mini Key-Value Store is another $3 and would exceed the credit).
- Check the Heroku billing page monthly and set a calendar reminder for month 22 (credits end at month 24, and cannot be renewed) and month 11 (domain renewal).
- Plan B when the credit ends: move to an Oracle Cloud Always Free VM running Docker Compose with Postgres on the same machine, which needs no student status.

Heroku notes for the agent:
- `Procfile`: `web: node apps/server/dist/index.js`; read `PORT` from the environment; `app.set("trust proxy", 1)`.
- Postgres connections use SSL (`ssl: { rejectUnauthorized: false }`); keep the connection pool small (the Mini plan has a low connection limit).
- Socket.IO `pingInterval` must stay well under 55 seconds because the platform router closes idle connections after that; the default of 25 seconds is fine.
- Build with `heroku-postbuild` (build shared, server and web). Run SQL migrations in a release-phase command.
- Email OTP (Release 6) needs a free transactional email provider; the Student Pack has no email-sending offer, so choose one when Release 6 starts.

---

## 25. Zero-cost amendments (these override earlier sections)

The project must run at **$0**. Anything that needs a paid or unconfirmed service is switched off or replaced.

### 25.1 Email verification is OFF at launch
Add the flag `FEATURE_EMAIL_VERIFICATION=false` to `.env.example`. While it is off:
- Do **not** build or show: "Verify with IUBAT email", "Log in with email", the Verified badge, the Verified-only match toggle, or the `/auth/otp/*` endpoints. Keep the database columns and tables (unused) so the feature can be switched on later.
- Everyone is a guest. Replace the Verified/Unverified lines at the start of a chat (Section 8.2) with one line: **"Everyone here is anonymous. Don't share personal info."** Do not send `partner.verified` in `match:found`.
- The Home hint and the Friends-panel verify cards (Sections 7.3, 11.2, 19.1) are hidden; the Friends panel keeps only the backup-code card.
- Nothing proves that a user is an IUBAT student. The copy may say "Made for IUBAT students" but must never claim users are verified or that only students can join.
- Guest identity, sessions, the backup code and everything else in Section 7.1 stay exactly as specified.

### 25.2 Admin login without email
Admins log in with **email (from the allowlist) + a long admin password + an authenticator-app code (TOTP)**. No email is sent.
- The `admins` table gets `password_hash text NOT NULL` (argon2id or bcrypt), and `totp_secret` becomes required (stored encrypted).
- The CLI `npm run admin:add -- you@example.com` generates a random password and a TOTP secret, and prints the password and a QR code once.
- Endpoint: `POST /admin/login { email, password, totp }`. Every failure returns the same generic error. Lock out after 5 failures in 15 minutes.
- `ADMIN_REQUIRE_2FA` is always true. This replaces the email-OTP admin login in Section 14.1, the `/admin/login/request` and `/admin/login/verify` endpoints in Section 17, and the OTP wording in Phase 9.

### 25.3 Pipeline: bringing verification back for free (later, not now)
Release 6 stays on hold. Candidate zero-cost routes, to be chosen later:
1. "Sign in with Google" restricted to the `iubat.edu` domain, if IUBAT mailboxes are Google accounts. It proves ownership of the address without sending any email.
2. The same with Microsoft sign-in, if IUBAT uses Microsoft 365.
3. A free tier of an email provider for OTP emails (confirm its current limits first).
Whichever is chosen must keep the existing rules: store only a hash of the email, never display it, and decide the badge on the server.

### 25.4 What stays as planned
Cloudflare Free and Turnstile, Sentry from the Student Pack, and the Heroku student-credit setup in Section 24.4 (one dyno, no add-ons) are unchanged.
