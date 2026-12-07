# Guion sustentación día 14

## 1 minuto intro
Microgrid Full Stack IIoT Smart Grids. Simulated 4-node microred PV+BESS+LOAD+GRID. Goal balance, safe mode, audit, realtime, persistence, extensible protocols.

## 3 minutos demo
`docker compose up --build -d`, open 5173, show 3001 health, `docker compose ps`. Show 4 nodes, balance, BESS, grid, safe, WebSockets, history, 1min aggregates, CSV, alerts, manual + approval, MQTT, Modbus optional.

## 5 minutos arquitectura
HTTP/MQTT/Modbus -> shared `ingestTelemetry` -> Zod -> TimescaleDB transaction -> `computeBalance` -> `decideControl` -> `control_events` + `alerts` -> WebSocket -> React. 

## 5 minutos código
`frontend/src/App.tsx`, `backend/src/index.ts`, `telemetry.ts`, `control.ts`, `db.ts`, `migrations`, `adapters/modbus.ts`, `simulator/simulate.py`, `docker-compose.yml`, `scripts/verify-day14.sh`.

## 2 minutos tests
`npm test`, `npm run build`, `npm run smoke`, `npm run verify:day14`, `npm audit`, `docker compose ps`, Timescale hypertable query.

## 2 minutos limitaciones
No hardware, no physical commands, no auth, no power flow, no ML, no OPC UA, no production certification. Manual approval audit only. 

## Q&A seguro
- **Consigna?** suggestion.
- **Automático?** flag, no actuator.
- **Duplicado?** messageId.
- **Pico?** safe_mode + alert.
- **Stale?** safe_mode + alert; no sweeper without new event.
- **DB?** Timescale raw + 1min + event tables.
- **MQTT?** Mosquitto + HTTP fallback.
- **Modbus?** read-only optional.
