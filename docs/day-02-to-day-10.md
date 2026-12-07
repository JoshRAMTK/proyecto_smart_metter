# Día 2 → Día 10

## Día 2 — ingesta robusta

- `messageId` idempotente.
- `schemaVersion=1`.
- `message_ids` + transacción.
- `LOG_LEVEL`.
- histórico raw.
- rehidratación.
- tests.

## Día 3 — TimescaleDB

- PostgreSQL + TimescaleDB.
- migración `001_init_timescale.sql`.
- `telemetry` hypertable.
- `telemetry_1min`.
- policy continuous aggregate.
- retención 90 días.
- `CREATE EXTENSION timescaledb`.
- no SQLite en runtime nuevo.

## Día 4 — seguridad

- `safe_mode`.
- invalid/stale.
- voltaje min/max.
- frecuencia min/max.
- `maxPowerW`, `POWER_MAX_W`.
- `maxCurrentA`, `CURRENT_MAX_A`.
- `temperatureC`, `maxTempC`, `TEMPERATURE_MAX_C`.
- SoC `10..95`.
- BESS `MAX_CHARGE_W`, `MAX_DISCHARGE_W`.
- `DEADBAND_W=250`, `HYSTERESIS_W=500`.
- `MIN_ACTION_INTERVAL_MS=5000`.
- no comandos físicos.

## Día 5 — dashboard

- métricas.
- consigna.
- WebSockets.
- `safe`.
- `mode`.
- `requiresApproval`.
- aprobar.
- alertas.
- auditoría.

## Día 6 — Docker

- `docker-compose.yml`.
- backend `Dockerfile`.
- frontend `Dockerfile`.
- `microgrid-db`.
- `restart`.
- `LOG_LEVEL=warn`.
- `docker compose up --build -d`.

## Día 7 — E2E + freeze

- `scripts/smoke-e2e.sh`.
- `npm run smoke`.
- builds.
- tests.
- README.
- docs.

## Día 8 — histórico

- `from/to`.
- raw histórico.
- `telemetry_1min`.
- CSV.
- rango `1h/24h/7d/all`.
- `Sparkline`.

## Día 9 — alertas

- persistent `alerts`.
- `severity`.
- `resolved_at`, `resolved_by`.
- `PATCH resolve`.
- frontend resolve.
- `GET /alerts`.
- `includeResolved`.

## Día 10 — modo + aprobación

- `automatic|manual`.
- `control_modes`.
- `PUT /control/mode`.
- `actor`.
- `command_approvals`.
- `POST /control/approve`.
- `GET /control/approvals`.
- `control_events` `command_approval`.
- no hardware.
