#!/usr/bin/env bash
# Quiker ERP — Safe Local Setup Script (Linux / macOS)
# Does NOT overwrite existing .env files, push to GitHub, deploy, or run production SQL.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "=== Quiker ERP Safe Local Setup ==="

if [[ ! -f "$ROOT/.env" && -f "$ROOT/.env.example" ]]; then
  cp "$ROOT/.env.example" "$ROOT/.env"
  echo "[Created] .env from .env.example — fill in your Supabase dev credentials."
else
  echo "[Kept] Existing .env untouched."
fi

if [[ ! -f "$ROOT/server/.env" && -f "$ROOT/server/.env.example" ]]; then
  cp "$ROOT/server/.env.example" "$ROOT/server/.env"
  echo "[Created] server/.env from server/.env.example — fill in server credentials."
else
  echo "[Kept] Existing server/.env untouched."
fi

npm --prefix "$ROOT" ci
npm --prefix "$ROOT/server" ci
npm --prefix "$ROOT" run typecheck
npm --prefix "$ROOT" run server:test

echo ""
echo "Setup complete! Start dev servers with:"
echo "  Frontend: npm run dev"
echo "  Backend:  npm run server:dev"
