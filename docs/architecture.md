# Architecture

## Context

```text
Operator
    │
    ▼
React Dashboard
    │
    ▼
Fastify API + WebSocket
    │
    ▼
TimescaleDB / PostgreSQL
    ▲
    │
    ├── HTTP POST
    ├── MQTT / Mosquitto
    └── Modbus TCP read-only optional
```

## Containers

```text
frontend 5173
backend 3001
db 5432 internal / 5433 host
simulator internal HTTP
mosquitto 1883
```

## Backend modules

```text
src/index.ts                 routes, shared ingest, WS, alerts, mode, approvals
src/telemetry.ts             Zod schemaVersion=1
src/control.ts               balance, safety, hysteresis, suggested command
src/db.ts                    pg pool, transactions, queries
src/migrate.ts               SQL migration runner
src/adapters/modbus.ts       read-only Modbus TCP
migrations/                  TimescaleDB SQL
```

MQTT uses `mqtt`, subscribes `microgrid/+/+/telemetry`, calls shared `ingestTelemetry`. HTTP fallback stays.

## Frontend modules

```text
main.tsx React root
App.tsx  state, REST, WS, UI
styles.css UI
```

## Persistence

```text
message_ids       idempotency
telemetry         raw hypertable
telemetry_1min    continuous aggregate
control_events    append-only audit
alerts            active/resolved alerts
control_modes     manual/automatic
command_approvals human approval log
```

## Control flow

```text
ingest
 → validate
 → insert transaction
 → update latest map
 → computeBalance
 → decideControl
 → insertControlEvent
 → persistAlerts
 → broadcast
 → React update
```

## Safety invariant

No physical command is emitted. `command` is suggestion. `approval` is audit. `safe_mode` blocks positive command suggestions. Modbus adapter is read-only. MQTT ingestion only.

## Known simplifications

No auth, no hardware dispatch, no power flow, no persistent `ControlState`, no distributed worker, no OPC UA.
