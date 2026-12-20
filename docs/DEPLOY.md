# Deployment and Database Portability

IUBAT Strangers runs as a **single Node.js service** that serves the API, Socket.IO server, and the built React web app (`apps/web/dist`), backed by plain **PostgreSQL 16**. No provider-specific database features, extensions, or disk state are used.

## Environment Variables

Copy `.env.example` and configure the required variables on your host:

- `NODE_ENV=production`
- `PORT` (provided by the platform or set to `4000`)
- `WEB_ORIGIN` (the exact public origin, e.g. `https://your-domain.example`)
- `DATABASE_URL` (PostgreSQL 16 connection string)
- `DATABASE_SSL` (`true` for managed hosts requiring TLS; `false` for local/private Postgres). When `true`, the app connects with `ssl: { rejectUnauthorized: false }`.
- `DATABASE_POOL_MAX` (keep small, e.g. `5`, on entry-level managed plans)
- `JWT_SECRET`, `SERVER_PEPPER`, `ADMIN_TOTP_ENCRYPTION_KEY` (long random secrets)
- `FEATURE_EMAIL_VERIFICATION=false`
- `ADMIN_EMAILS` (comma-separated allowlist)
- `ADMIN_REQUIRE_2FA=true`
- `TURNSTILE_SECRET` (production secret key)

## Build, Migrate, and Start

```bash
npm run build       # builds packages/shared, apps/server, and apps/web
npm run migrate     # applies SQL migrations in apps/server/migrations/
npm start           # starts node apps/server/dist/index.js
```

Both `Procfile` (`web: node apps/server/dist/index.js`) and `Dockerfile` (default `production` stage) start the exact same process.

Health check endpoint: `GET /health` (returns `200` with `{ status: "ok", db: "up" }` when Postgres is reachable, `503` otherwise).

## Moving the Database Between Any Two PostgreSQL Hosts

The portability scripts wrap standard `pg_dump` and `psql` with `--no-owner --no-acl --clean --if-exists` so dumps restore cleanly regardless of role names on the target host.

1. **Dump from the source database:**

   ```bash
   DATABASE_URL="postgres://user:pass@source-host:5432/dbname" DATABASE_SSL=true npm run db:dump
   ```

   This writes a timestamped file under `dumps/iubat-strangers-<timestamp>.sql`.

2. **Restore into the target database:**

   ```bash
   DATABASE_URL="postgres://user:pass@target-host:5432/dbname" DATABASE_SSL=false npm run db:restore -- dumps/iubat-strangers-<timestamp>.sql
   ```

3. **Verify:**
   Run `npm run migrate` (should report no pending migrations) and check `GET /health`.

4. **Switch traffic:**
   Update `DATABASE_URL` / `DATABASE_SSL` in the app host, restart, and update DNS to point to the new server.

> If `pg_dump` / `psql` are not installed on your laptop, you can run them from a `postgres:16-alpine` container (`docker run --rm -i postgres:16-alpine pg_dump ...`).

## Hosting Notes (Free / Student-Credit Setup)

### Heroku (Single Dyno + Postgres Mini)

- Use **one** app, **one** Basic dyno ($7/month), and **Heroku Postgres Mini** ($5/month). Total: $12/month (stays inside the $13/month student credit). Never add a second dyno or paid add-on (including Redis).
- `Procfile` defines `web: node apps/server/dist/index.js`.
- Set `DATABASE_SSL=true` and `DATABASE_POOL_MAX=5` (the Mini plan has a low connection limit).
- Run `npm run build` during build (for example via a build script/buildpack) and `npm run migrate` in the release phase (`release: npm run migrate`).
- `app.set("trust proxy", 1)` and `PORT` from env are already configured.
- Socket.IO `pingInterval` is `25000` ms (well under the 55-second router idle timeout).

### Cloudflare (DNS, TLS, DDoS, Turnstile)

- Put Cloudflare Free in front of your domain for TLS, DDoS protection, and Turnstile bot checks.
- Set `WEB_ORIGIN` to the final HTTPS domain once connected.
- Before a domain is attached, you can test locally with a free Cloudflare Tunnel pointing at `http://localhost:4000` after running `npm run build && npm start`.

### Moving to a VM Later

- When student credits end, deploy the `Dockerfile` or `docker-compose.yml` (with plain PostgreSQL 16) on any VM such as an Oracle Cloud Always Free VM.
- Restore the dump with `npm run db:restore`, set env vars, and switch DNS. No code changes are required.

## Safe Frequent Deploys and Restarts

Active stranger chat rooms live in server RAM, so every restart ends current chats:

- Deploy during quiet hours when possible.
- Migrations must stay backward compatible (add columns/tables first, remove later).
- On `SIGTERM`, the server stops accepting new queue joins, emits `server:restarting`, runs the counter flush hook, and exits cleanly within `SHUTDOWN_GRACE_MS` (default `25000` ms).
