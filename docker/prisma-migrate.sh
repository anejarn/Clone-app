#!/bin/sh
# One-off migration step of the production image: `docker compose -f docker-compose.prod.yml run --rm migrate`.
# Applies the pending migrations (never resets anything), then shows the status.
set -eu
: "${DATABASE_URL:?DATABASE_URL is required}"
cd /opt/migrate
node node_modules/prisma/build/index.js migrate deploy
node node_modules/prisma/build/index.js migrate status
