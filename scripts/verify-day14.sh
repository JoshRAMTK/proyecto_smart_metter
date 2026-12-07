#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT/backend"
npm test
npm run build
npm audit
npm run smoke

cd "$ROOT/frontend"
npm run build
npm audit

printf '\nDay 14 verification OK\n'
