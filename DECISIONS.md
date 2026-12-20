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
