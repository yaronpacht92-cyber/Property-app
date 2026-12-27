#!/usr/bin/env bash
# Vercel build: generate Prisma client, migrate only on production, then build.
# Preview shares the production DATABASE_URL; migrating there can drop columns
# before production code updates and break the live site mid-deploy.
set -euo pipefail

echo "→ prisma generate"
npx prisma generate

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set; cannot run migrations or serve the app."
  exit 1
fi

if [[ "${VERCEL_ENV:-}" == "production" ]]; then
  # Prefer a direct (non-pooler) connection for migrations. Neon pooler links often
  # fail or hang on prisma migrate deploy during Vercel builds.
  MIGRATE_URL="${DATABASE_URL_UNPOOLED:-${DIRECT_URL:-$DATABASE_URL}}"
  if [[ "$MIGRATE_URL" == *"-pooler."* ]]; then
    MIGRATE_URL="${MIGRATE_URL/-pooler./.}"
    echo "→ using non-pooler host for migrations"
  fi

  migrate_host="$(node -e 'try{const u=new URL(process.argv[1]); console.log(u.hostname)}catch{console.log("unknown")}' "$MIGRATE_URL")"
  echo "→ prisma migrate deploy (host: ${migrate_host})"

  attempts=0
  until DATABASE_URL="$MIGRATE_URL" npx prisma migrate deploy; do
    attempts=$((attempts + 1))
    if [[ "$attempts" -ge 3 ]]; then
      echo "ERROR: prisma migrate deploy failed after ${attempts} attempts"
      exit 1
    fi
    echo "WARN: migrate deploy failed (attempt ${attempts}); retrying in 5s…"
    sleep 5
  done
else
  echo "→ skip prisma migrate deploy (VERCEL_ENV=${VERCEL_ENV:-unset}; production only)"
fi

echo "→ next build"
npx next build
