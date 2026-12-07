# Demo día 14

```bash
cd /home/guts/Documentos/proyecto_smart_metter
docker compose up --build -d
npm --prefix backend run verify:day14
```

Open `http://localhost:5173`.

1. Health `http://localhost:3001/api/v1/health`.
2. `docker compose ps`.
3. Show simulator nodes.
4. Show WebSocket connected.
5. Show balance + safe + suggested command.
6. Show raw history + 1min aggregate + CSV.
7. Show alerts + resolve.
8. Set manual + approve + `command_approvals`.
9. MQTT `mosquitto_pub`.
10. Modbus optional read-only.
11. Honest limitations.

Freeze: no hardware commands, no auth, no OPC UA, no ML.
