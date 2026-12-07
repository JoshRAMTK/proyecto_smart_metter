# Render public demo

`render.yaml` is a starting Blueprint. **Not tested against a live Render account in this environment.**

## Clarify

Production here means **public demo link**, not industrial production. No hardware, no physical commands.

## Render pieces

- `microgrid-backend` Docker web service.
- `microgrid-frontend` Docker web service (or static site alternative).
- `microgrid-simulator` worker (optional; omit for real telemetry).
- **external TimescaleDB required**. Render PostgreSQL is not automatically TimescaleDB. Need `CREATE EXTENSION timescaledb` support or Timescale Cloud/self-hosted TimescaleDB.
- MQTT disabled by default. If no Mosquitto on Render, use HTTP + simulator or external MQTT.
- Modbus disabled.

## Required env

Backend `DATABASE_URL`, for example `postgres://...?sslmode=require`.  
`npm run db:migrate && npm run start`.  
`PORT` provided by Render.

Frontend build-time:

```text
VITE_API_URL=https://microgrid-backend.onrender.com
VITE_WS_URL=wss://microgrid-backend.onrender.com/ws
```

Replace with actual backend service URL.  
**`VITE_*` require rebuild**, not only restart.

Simulator worker:

```text
BACKEND_URL=https://microgrid-backend.onrender.com
```

## Static alternative for frontend

Render Static Site: build `npm ci && npm run build`, publish `dist`, set `VITE_API_URL` / `VITE_WS_URL`.

## Security warning

No auth/RBAC/TLS app-level. Public demo link means anyone can read app, post telemetry, set mode, approve audit commands. No physical hardware, but still restrict if sensitive. `actor` is not authenticated.
