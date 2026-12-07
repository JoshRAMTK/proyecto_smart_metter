# Demo día 10

## 1. Levantar

```bash
docker compose up --build -d
docker compose ps
```

Abrir `http://localhost:5173`.

## 2. Mostrar tempo real

Simulador activo. 4 nodos `pv-01`, `load-01`, `bess-01`, `grid-01`, `voltageV=400`, `frequencyHz=50`, `site-01`.

## 3. Mostrar persistencia

```sql
SELECT count(*) FROM telemetry;
SELECT count(*) FROM message_ids;
SELECT hypertable_schema, hypertable_name
FROM timescaledb_information.hypertables
WHERE hypertable_name='telemetry';
```

## 4. Mostrar agregados

```sql
CALL refresh_continuous_aggregate('telemetry_1min', NULL, NULL);
SELECT * FROM telemetry_1min ORDER BY bucket DESC LIMIT 5;
```

```bash
curl "http://localhost:3001/api/v1/telemetry/aggregates?siteId=site-01&limit=5"
```

## 5. Mostrar pico voltaje

Insertar `voltageV=999`, `messageId` único, `measuredAt` actual. Esperar `safe_mode`, `UNSAFE`, `ENTER_SAFE_MODE`, `VOLTAGE_HIGH`.

## 6. Mostrar alertas

```bash
curl "http://localhost:3001/api/v1/alerts?siteId=site-01"
```

Resolver con `PATCH /api/v1/alerts/:alertId/resolve`, `actor`.

## 7. Mostrar CSV

```bash
curl "http://localhost:3001/api/v1/telemetry/export.csv?siteId=site-01" -o telemetry.csv
```

## 8. Mostrar modo manual

```bash
curl -X PUT http://localhost:3001/api/v1/control/mode \
  -H 'Content-Type: application/json' \
  -d '{"siteId":"site-01","mode":"manual","actor":"jury"}'
```

`requiresApproval=true` en consigna no-`NONE`.

## 9. Mostrar aprobación

```bash
curl -X POST http://localhost:3001/api/v1/control/approve \
  -H 'Content-Type: application/json' \
  -d '{"siteId":"site-01","actor":"jury","command":{"type":"CHARGE_BESS","nodeId":"bess-01","targetPowerW":1000},"reason":"demo"}'
```

```sql
SELECT * FROM command_approvals ORDER BY id DESC LIMIT 5;
SELECT * FROM control_events WHERE event_type='command_approval' ORDER BY id DESC LIMIT 5;
```

## 10. Cerrar honestamente

Implementado día 2→10, no certificación. No comandos físicos, no auth, no MQTT, no hardware. 
