# Día 11 → Día 14

## Día 11 — MQTT
- `mqtt` package.
- `microgrid/+/+/telemetry`.
- `MQTT_ENABLED`, `MQTT_URL`, `MQTT_TOPIC`, `MQTT_RECONNECT_MS`.
- Mosquitto service.
- shared `ingestTelemetry`.
- HTTP fallback.
- invalid payload ignored.
- QoS 1.
- verified `mosquitto_pub`.

## Día 12 — Modbus TCP
- `modbus-serial`.
- read-only `readHoldingRegisters` / `readInputRegisters`.
- polling.
- unit id.
- register map.
- scales.
- telemetry mapping.
- `MODBUS_ENABLED=false`.
- no writes.
- tests mapping.
- no real hardware test.

## Día 13 — pruebas + docs + arquitectura + limitaciones
- tests 20.
- build.
- smoke.
- audit.
- `docs/architecture.md`.
- `docs/mqtt.md`.
- `docs/modbus-tcp.md`.
- `docs/security.md`.
- `docs/limitations.md`.
- `docs/sustentacion.md`.

## Día 14 — demo + sustentación + bugs críticos + freeze
- `scripts/verify-day14.sh`.
- `npm run verify:day14`.
- `docs/demo-day-14.md`.
- `docs/sustentacion.md`.
- final `docker compose up --build -d`.
- no commit/push unless requested.
