#!/usr/bin/env bash
# Vercel production/preview build: generate client, apply migrations, then build.
set -euo pipefail

echo "→ prisma generate"
npx prisma generate

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set; cannot run migrations or serve the app."
  exit 1
fi

echo "→ prisma migrate deploy"
npx prisma migrate deploy

echo "→ next build"
npx next build
