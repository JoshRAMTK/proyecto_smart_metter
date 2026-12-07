# Modbus TCP día 12

Read-only adapter `backend/src/adapters/modbus.ts`. No writes to registers/coils. No physical commands.

`MODBUS_ENABLED=false` default. When true, app fails if TCP connect fails; configure correct host/port/unit/register map.

## Registers

Default assumes holding registers from `MODBUS_REGISTER_START`, `MODBUS_REGISTER_COUNT=8`, `MODBUS_UNIT_ID=1`, `MODBUS_PORT=502`, `MODBUS_REGISTER_TYPE=holding`.

Default map relative to start:

```text
0 pW
1 voltageV
2 currentA
3 frequencyHz
4 socPct
5 temperatureC
```

All registers can be overridden:

```text
MODBUS_P_W_REGISTER
MODBUS_VOLTAGE_V_REGISTER
MODBUS_CURRENT_A_REGISTER
MODBUS_FREQUENCY_HZ_REGISTER
MODBUS_SOC_PCT_REGISTER
MODBUS_TEMPERATURE_C_REGISTER
```

Scales:

```text
MODBUS_P_W_SCALE=1
MODBUS_VOLTAGE_V_SCALE=1
MODBUS_CURRENT_A_SCALE=1
MODBUS_FREQUENCY_HZ_SCALE=1
MODBUS_SOC_PCT_SCALE=1
MODBUS_TEMPERATURE_C_SCALE=1
```

Example:

```text
MODBUS_ENABLED=true
MODBUS_HOST=192.168.1.50
MODBUS_PORT=502
MODBUS_UNIT_ID=1
MODBUS_NODE_ID=meter-01
MODBUS_SITE_ID=site-01
MODBUS_NODE_TYPE=OTHER
MODBUS_REGISTER_START=0
MODBUS_REGISTER_COUNT=8
MODBUS_P_W_SCALE=10
MODBUS_FREQUENCY_HZ_SCALE=0.01
```

`MODBUS_NODE_TYPE=PV|BESS|LOAD|GRID|OTHER`.

## Limitations

16-bit unsigned registers only. No 32-bit float/int combination, no word order swap, no signed decoding, no coil reads, no writes. Real meters need exact manufacturer map and scale. **No hardware certification.**

## OPC UA

Not implemented. Could add `node-opcua` / `asyncua` adapter mapping OPC UA nodes to same telemetry schema. 
