# ---- Base / Dev dependencies stage ----
FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm install --no-audit --no-fund

# ---- Dev stage (used by docker-compose.yml for local development) ----
FROM deps AS dev
COPY . .
EXPOSE 4000 5173

# ---- Build stage ----
FROM deps AS builder
COPY . .
RUN npm run build

# ---- Production runtime stage (single service: API + Socket.IO + built web app) ----
FROM node:20-alpine AS production
WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/apps/server/dist apps/server/dist
COPY --from=builder /app/apps/server/migrations apps/server/migrations
COPY --from=builder /app/apps/server/scripts apps/server/scripts
COPY --from=builder /app/apps/web/dist apps/web/dist
COPY --from=builder /app/scripts scripts

EXPOSE 4000
CMD ["node", "apps/server/dist/index.js"]
