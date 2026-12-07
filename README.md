# Microgrid Energy Management Platform

Plataforma Full Stack + IIoT + Smart Grids para monitorear, auditar y gobernar una microrred simulada.

## Stack

- **Frontend:** React + TypeScript + Vite, WebSockets, histórico, gráfica SVG, alertas, CSV, modo manual/automático.
- **Backend:** Node.js 24 + TypeScript + Fastify + WebSockets + Zod.
- **DB:** PostgreSQL 16 + TimescaleDB.
- **Series temporales:** `telemetry` `hypertable`, `telemetry_1min` continuous aggregate, retención 90 días raw.
- **Auditoría:** `control_events`, `alerts`, `command_approvals`, `control_modes`.
- **Simulación:** Python 3 sin dependencias externas.
- **Infra:** Docker Compose.
- **Protocolos:** HTTP POST versionado + MQTT + Mosquitto. Modbus TCP read-only opcional. OPC UA queda como siguiente integración industrial.
- **Control:** `safe_mode`, límites físicos básicos, histéresis, `minActionIntervalMs`, **consignas no destructivas**. No envía comandos reales a hardware.

## Arquitectura

```text
Simulador Python / hardware futuro
        │
        ▼
POST /api/v1/telemetry
        │
        ▼
Zod schemaVersion=1
        │
        ▼
PostgreSQL + TimescaleDB
        │
        ├── telemetry hypertable
        ├── message_ids idempotencia
        ├── telemetry_1min
        ├── control_events
        ├── alerts
        ├── control_modes
        └── command_approvals
        │
        ▼
computeBalance + decideControl
        │
        ▼
WebSocket /ws
        │
        ▼
React dashboard
```

## Convención de signos

```text
pW > 0            → inyecta energía
pW < 0            → consume energía
LOAD.pW           → consumo negativo
BESS.pW > 0       → descarga batería
BESS.pW < 0       → carga batería
GRID.pW > 0       → importa de red principal
GRID.pW < 0       → exporta a red principal
```

Balance principal:

```text
P_balance = PV + BESS + LOAD
```

`GRID` se muestra por separado. `totalInjectedW` incluye `GRID`.

## Arranque recomendado: Docker Compose

```bash
cd /home/guts/Documentos/proyecto_smart_metter
docker compose up --build -d
```

Servicios:

```text
frontend   http://localhost:5173
backend    http://localhost:3001
db         localhost:5433 -> container 5432
simulator  Python interno, BACKEND_URL=http://backend:3001
mosquitto  MQTT localhost:1883
```

DB externa:

```text
postgres://microgrid:microgrid@localhost:5433/microgrid
```

Ver estado:

```bash
docker compose ps
docker compose logs backend --tail=80
```

Smoke E2E:

```bash
cd backend
npm run smoke
```

Detener:

```bash
docker compose down
```

No borrar volumen salvo que quieras perder datos:

```bash
docker compose down -v
```

## Arranque sin Docker

Necesitas PostgreSQL + TimescaleDB con `CREATE EXTENSION timescaledb`.

### Variables

```bash
cp .env.example .env
```

```text
DATABASE_URL=postgres://microgrid:microgrid@localhost:5432/microgrid
PORT=3001
LOG_LEVEL=warn
```

### Backend

```bash
cd backend
npm install
npm run build
npm run db:migrate
npm run dev
```

Backend:

```text
http://localhost:3001
```

Migración:

```text
backend/migrations/001_init_timescale.sql
backend/src/migrate.ts
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

```text
http://localhost:5173
```

### Simulador

```bash
cd /home/guts/Documentos/proyecto_smart_metter
python3 simulator/simulate.py
```

Una sola ronda:

```bash
ITERATIONS=1 PERIOD_S=0 python3 simulator/simulate.py
```

## Contrato de telemetría

`POST /api/v1/telemetry`

```json
{
  "schemaVersion": 1,
  "messageId": "uuid-unico",
  "siteId": "site-01",
  "nodeId": "pv-01",
  "nodeType": "PV",
  "measuredAt": "2026-12-06T16:00:00.000Z",
  "sequence": 1,
  "pW": 120000,
  "voltageV": 400,
  "currentA": 300,
  "frequencyHz": 50,
  "socPct": null,
  "quality": "valid",
  "temperatureC": null,
  "maxPowerW": null,
  "maxCurrentA": null,
  "maxTempC": null
}
```

`nodeType`: `PV`, `BESS`, `LOAD`, `GRID`, `OTHER`.  
`quality`: `valid`, `estimated`, `stale`, `invalid`.  
`messageId` idempotente.

## Endpoints

```text
GET  /api/v1/health
POST /api/v1/telemetry
GET  /api/v1/telemetry?siteId=&nodeId=&from=&to=&limit=
GET  /api/v1/telemetry/latest
GET  /api/v1/telemetry/aggregates?siteId=&nodeId=&from=&to=&limit=
GET  /api/v1/telemetry/export.csv?siteId=&nodeId=&from=&to=
GET  /api/v1/balance?siteId=site-01
GET  /api/v1/events?siteId=site-01&limit=100
GET  /api/v1/alerts?siteId=site-01&includeResolved=false&limit=100
PATCH /api/v1/alerts/:alertId/resolve
GET  /api/v1/control/mode?siteId=site-01
PUT  /api/v1/control/mode
POST /api/v1/control/approve
GET  /api/v1/control/approvals?siteId=site-01&limit=100
WS   /ws
```

### Modo manual/automático

```bash
curl -X PUT http://localhost:3001/api/v1/control/mode \
  -H 'Content-Type: application/json' \
  -d '{"siteId":"site-01","mode":"manual","actor":"operator"}'
```

### Aprobar consigna

```bash
curl -X POST http://localhost:3001/api/v1/control/approve \
  -H 'Content-Type: application/json' \
  -d '{
    "siteId":"site-01",
    "actor":"operator",
    "command":{"type":"CHARGE_BESS","nodeId":"bess-01","targetPowerW":1000},
    "reason":"Aprobado en dashboard",
    "source":"frontend"
  }'
```

**No hay auth hoy.** `actor` es nombre auditado, no seguridad. **Aprobación no dispara hardware.**

## WebSockets

```text
ws://localhost:3001/ws
```

Mensajes:

```json
{"type":"telemetry","data":{}}
{"type":"balance","data":{}}
{"type":"control","data":{}}
{"type":"alerts","data":[]}
{"type":"controlMode","data":{}}
{"type":"approval","data":{}}
```

## Base de datos

### `message_ids`

Idempotencia `message_id PRIMARY KEY`, transacción `BEGIN/COMMIT`, duplicado no crea telemetría ni evaluación.

### `telemetry`

TimescaleDB `hypertable` por `measured_at`, `PRIMARY KEY (measured_at,id)`, `payload_json JSONB`, raw fields, `temperature_c`, `max_power_w`, `max_current_a`, `max_temp_c`.

Retención:

```text
90 días raw
```

### `telemetry_1min`

Continuous aggregate:

```text
bucket site_id node_id avg_p_w min_p_w max_p_w avg_voltage_v avg_frequency_hz avg_soc_pct sample_count
```

Policy cada minuto. Refresh manual si hace falta:

```sql
CALL refresh_continuous_aggregate('telemetry_1min', NULL, NULL);
```

### `control_events`

`event_type`, `decision`, `safe`, `reason`, `command_json`, `balance_json`, `actor`, `created_at`.

### `alerts`

`STALE_NODE`, `INVALID_DATA`, `VOLTAGE_LOW`, `VOLTAGE_HIGH`, `FREQUENCY_LOW`, `FREQUENCY_HIGH`, `OVERPOWER`, `OVERCURRENT`, `SOC_LOW`, `SOC_HIGH`, `THERMAL`; `resolved_at`, `resolved_by`.

### `control_modes`

`automatic|manual`, `updated_by`, `updated_at`.

### `command_approvals`

`approval_id`, `site_id`, `actor`, `command_json`, `approved`, `reason`, `source`, `created_at`.

## Seguridad / control

`safe_mode` si:

- `invalid` / `stale`
- nodo sin datos
- voltaje fuera `VOLTAGE_MIN_V=320`, `VOLTAGE_MAX_V=480`
- frecuencia fuera `FREQUENCY_MIN_HZ=49.5`, `FREQUENCY_MAX_HZ=50.5`
- `abs(pW)>maxPowerW` o `POWER_MAX_W=500000`
- `abs(currentA)>maxCurrentA` o `CURRENT_MAX_A=2000`
- `temperatureC>maxTempC` o `TEMPERATURE_MAX_C=85`
- `socPct<10` o `socPct>95` si hay BESS

BESS:

```text
MAX_CHARGE_W=50000
MAX_DISCHARGE_W=50000
SOC_MIN_PCT=10
SOC_MAX_PCT=95
DEADBAND_W=250
HYSTERESIS_W=500
MIN_ACTION_INTERVAL_MS=5000
STALE_AFTER_MS=15000
```

No validación power-flow completa, no interlock hardware, no certificación.

## Tests

```bash
cd backend
npm test
npm run build
```

Smoke:

```bash
npm run smoke
npm run verify:day14
```

Frontend:

```bash
cd frontend
npm run build
```

## Docs

```text
docs/architecture.md
docs/day-02-to-day-10.md
docs/day-11-to-day-14.md
docs/demo-day-10.md
docs/demo-day-14.md
docs/mqtt.md
docs/modbus-tcp.md
docs/security.md
docs/limitations.md
docs/sustentacion.md
```

## Fuera de alcance todavía

- hardware real
- comandos físicos reales
- auth/RBAC/TLS
- OPC UA
- GridLAB-D
- power flow físico completo
- blockchain/P2P
- predicción ML
- multi-site SaaS
