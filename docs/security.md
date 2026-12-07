# Seguridad

## Current

- Zod validation.
- `messageId` idempotency.
- `safe_mode`.
- safe invalid/stale checks.
- no physical command dispatch.
- `approval` audit only.
- append-only-style `control_events`.
- no secrets in source.
- `.env` ignored.

## Not implemented

- auth
- RBAC
- TLS
- OIDC
- CSRF/CORS hardening
- rate limiting
- secret rotation
- signed telemetry
- hardware safety interlock
- audit hash chain
- tenant isolation
- encrypted DB
- mTLS MQTT
- Mosquitto `allow_anonymous=false` in production
- OPC UA security
- Modbus security (inherently insecure; isolate OT network)

## Actor

`actor` in approvals is self-reported. It is audit metadata, not authentication. `PATCH resolve` also accepts `actor`. 
