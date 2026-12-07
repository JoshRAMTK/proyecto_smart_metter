# MQTT día 11

## Topic

```text
microgrid/{siteId}/{nodeId}/telemetry
```

Default subscribe:

```text
microgrid/+/+/telemetry
```

Payload must satisfy `schemaVersion=1` telemetry schema. `siteId/nodeId` in payload are authoritative. `messageId` dedupes.

## Backend env

```text
MQTT_ENABLED=true
MQTT_URL=mqtt://mosquitto:1883
MQTT_TOPIC=microgrid/+/+/telemetry
MQTT_CLIENT_ID=microgrid-backend
MQTT_RECONNECT_MS=5000
```

`MQTT_ENABLED=false` default outside Docker Compose. HTTP fallback always stays.

## Mosquitto

`mosquitto/mosquitto.conf`:

```text
listener 1883
allow_anonymous true
persistence false
```

Docker service `mosquitto`, host `localhost:1883`. **No auth/TLS demo only.**

## QoS

Subscription QoS 1. Publish QoS 1 recommended. `messageId` idempotency protects duplicates. Invalid payload logged and ignored.

## Verified

Docker `mosquitto_pub` inserted `mqtt-day-11-001`; `GET /api/v1/telemetry?nodeId=mqtt-01` returned persisted row.

## No commands

No MQTT publishing of actuator commands. Ingestion only.
