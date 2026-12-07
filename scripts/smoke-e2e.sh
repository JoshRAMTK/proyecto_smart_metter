#!/usr/bin/env bash
set -euo pipefail

BACKEND_URL="${BACKEND_URL:-http://localhost:3001}"
FRONTEND_URL="${FRONTEND_URL:-http://localhost:5173}"
SITE_ID="${SITE_ID:-site-01}"
MESSAGE_ID="smoke-$(date +%s)-$$"
PAYLOAD_FILE="${TMPDIR:-/tmp/opencode}/microgrid-smoke-payload.json"

mkdir -p "$(dirname "$PAYLOAD_FILE")"

curl -fsS --retry 10 --retry-delay 1 --retry-connrefused "$BACKEND_URL/api/v1/health"
curl -fsS --retry 10 --retry-delay 1 --retry-connrefused "$FRONTEND_URL" >/dev/null

node --input-type=module - "$PAYLOAD_FILE" "$MESSAGE_ID" "$SITE_ID" <<'NODE'
import { writeFileSync } from 'node:fs';
const [file, messageId, siteId] = process.argv.slice(2);
writeFileSync(file, JSON.stringify({
  schemaVersion: 1,
  messageId,
  siteId,
  nodeId: 'smoke-pv',
  nodeType: 'PV',
  measuredAt: new Date().toISOString(),
  sequence: 1,
  pW: 1000,
  voltageV: 400,
  currentA: 2.5,
  frequencyHz: 50,
  quality: 'valid'
}, null, 2));
NODE

FIRST_RESPONSE="$(curl -fsS -X POST "$BACKEND_URL/api/v1/telemetry" -H 'Content-Type: application/json' --data-binary @"$PAYLOAD_FILE")"
printf '%s\n' "$FIRST_RESPONSE" | grep -q '"duplicate":false'

SECOND_RESPONSE="$(curl -fsS -X POST "$BACKEND_URL/api/v1/telemetry" -H 'Content-Type: application/json' --data-binary @"$PAYLOAD_FILE")"
printf '%s\n' "$SECOND_RESPONSE" | grep -q '"duplicate":true'

curl -fsS "$BACKEND_URL/api/v1/telemetry?siteId=$SITE_ID&nodeId=smoke-pv&limit=5" | grep -q "$MESSAGE_ID"
curl -fsS "$BACKEND_URL/api/v1/balance?siteId=$SITE_ID" | grep -q '"siteId"'
curl -fsS "$BACKEND_URL/api/v1/telemetry/aggregates?siteId=$SITE_ID&limit=5" | grep -q '"aggregates"'
curl -fsS "$BACKEND_URL/api/v1/alerts?siteId=$SITE_ID" | grep -q '"alerts"'
curl -fsS "$BACKEND_URL/api/v1/control/mode?siteId=$SITE_ID" | grep -q '"mode"'
curl -fsS "$BACKEND_URL/api/v1/telemetry/export.csv?siteId=$SITE_ID&nodeId=smoke-pv" | grep -q 'messageId'

printf '\nSmoke E2E OK\n'
