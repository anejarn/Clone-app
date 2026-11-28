# syntax=docker/dockerfile:1.7
# Sigma — production image (docs/DEPLOIEMENT.md). One image, three uses, chosen by the command:
#   web (default)  node server.js                          Next.js standalone server on PORT (3000)
#   worker         node dist/scripts/worker.mjs            background jobs (iCal every 10 min, e-mails, purges)
#   migrations     prisma-migrate                          one-off `prisma migrate deploy`, before starting a new version
#                  (also a small image of its own: --target migrate)
# Maintenance: node dist/scripts/rotate-secrets.mjs, node dist/scripts/identity-purge.mjs.
# Runs as the unprivileged user « sigma » (uid 10001); uploads in /data/uploads (a volume).
# The build reads the database (see « build » below). Behind a TLS-inspecting proxy only: `docker build --secret id=build_ca,src=<proxy CA bundle> .` (optional).

ARG NODE_IMAGE=node:22-bookworm-slim

# ---- base: Node + pnpm (version from package.json « packageManager ») + OpenSSL for Prisma's schema engine
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* \
 && corepack enable
WORKDIR /app

# ---- deps: every dependency (the build needs the dev ones); `prisma generate` runs in postinstall
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN --mount=type=cache,id=pnpm,target=/pnpm/store --mount=type=secret,id=build_ca,required=false \
    NODE_EXTRA_CA_CERTS=$([ -f /run/secrets/build_ca ] && echo /run/secrets/build_ca) pnpm install --frozen-lockfile

# ---- build: Next.js standalone output + the worker bundle. `next build` prerenders the public catalogue's static
# shells (cached components), so it READS the database: its URL comes as a build secret (never stored in the image):
#   docker build --network host --secret id=database_url,env=DATABASE_URL -t sigma:<version> .
# No other secret is needed at build time (a placeholder BETTER_AUTH_SECRET only lets the modules load).
FROM deps AS build
COPY . .
ENV NEXT_OUTPUT=standalone NODE_ENV=production
# next/font downloads the fonts at build time (Google Fonts).
RUN --mount=type=secret,id=build_ca,required=false --mount=type=secret,id=database_url,required=true \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca SSL_CERT_FILE=/run/secrets/build_ca; fi \
 && export DATABASE_URL="$(cat /run/secrets/database_url)" BETTER_AUTH_SECRET=build-only-not-a-secret-0123456789abcdef \
 && pnpm exec prisma generate && pnpm build && pnpm build:worker

# ---- migrate: the Prisma CLI alone (exact versions of the lockfile) and the migrations, for `prisma migrate deploy`.
# Needs no database to build: `docker build --target migrate -t sigma-migrate .` (first deploy: migrate, then build
# the app, whose build reads the migrated database).
FROM base AS migrate
WORKDIR /opt/migrate
RUN --mount=type=secret,id=build_ca,required=false printf '{"name":"sigma-migrate","private":true,"type":"module"}' > package.json \
 && NODE_EXTRA_CA_CERTS=$([ -f /run/secrets/build_ca ] && echo /run/secrets/build_ca) npm install --no-audit --no-fund --omit=dev prisma@7.10.0 dotenv@18.0.7 \
 && npm cache clean --force
COPY prisma/schema.prisma prisma/schema.prisma
COPY prisma/migrations prisma/migrations
COPY docker/prisma.config.migrate.ts prisma.config.ts
COPY --chmod=755 docker/prisma-migrate.sh /usr/local/bin/prisma-migrate
USER node
CMD ["prisma-migrate"]

# ---- runtime
FROM ${NODE_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 sigma && useradd --system --uid 10001 --gid sigma --home-dir /app --shell /usr/sbin/nologin sigma \
 && mkdir -p /data/uploads && chown sigma:sigma /data/uploads
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads
WORKDIR /app
COPY --from=build --chown=sigma:sigma /app/.next/standalone ./
COPY --from=build --chown=sigma:sigma /app/.next/static ./.next/static
COPY --from=build --chown=sigma:sigma /app/public ./public
COPY --from=build --chown=sigma:sigma /app/dist ./dist
# The migrations: read by GET /api/health (pending ones) and applied by prisma-migrate.
COPY --from=build --chown=sigma:sigma /app/prisma/migrations ./prisma/migrations
# The app image can migrate too (prisma-migrate), with the same files as the « migrate » target.
COPY --from=migrate --chown=sigma:sigma /opt/migrate /opt/migrate
COPY --from=migrate /usr/local/bin/prisma-migrate /usr/local/bin/prisma-migrate
USER sigma
EXPOSE 3000
VOLUME ["/data/uploads"]
# Liveness of the web server only (any HTTP answer): the service's real health, worker included, is GET /api/health,
# watched by the external monitor. docker-compose.prod.yml gives the worker its own check.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health',{method:'HEAD'}).then(()=>process.exit(0),()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
