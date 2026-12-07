#!/usr/bin/env python3
"""Simulador sin dependencias externas para probar la microrred.

Convención:
- pW > 0: potencia inyectada hacia la microrred.
- pW < 0: consumo o exportación.
- LOAD.pW se envía negativo.
"""

from __future__ import annotations

import json
import math
import os
import time
import urllib.request
import uuid
from datetime import datetime, timezone

BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:3001").rstrip("/")
SITE_ID = os.getenv("SITE_ID", "site-01")
PERIOD_S = float(os.getenv("PERIOD_S", "1.0"))
ITERATIONS = int(os.getenv("ITERATIONS", "0"))  # 0 = infinito

sequence = 0
soc_pct = 55.0


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def send(node_id: str, node_type: str, p_w: float, soc: float | None = None) -> None:
    global sequence
    sequence += 1

    payload = {
        "schemaVersion": 1,
        "messageId": str(uuid.uuid4()),
        "siteId": SITE_ID,
        "nodeId": node_id,
        "nodeType": node_type,
        "measuredAt": iso_now(),
        "sequence": sequence,
        "pW": round(p_w, 3),
        "voltageV": 400.0,
        "currentA": round(abs(p_w) / 400.0, 3),
        "frequencyHz": 50.0,
        "socPct": round(soc, 3) if soc is not None else None,
        "quality": "valid",
    }

    request = urllib.request.Request(
        f"{BACKEND_URL}/api/v1/telemetry",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    with urllib.request.urlopen(request, timeout=5) as response:
        response.read()


def main() -> None:
    global soc_pct

    iteration = 0

    while ITERATIONS == 0 or iteration < ITERATIONS:
        iteration += 1
        t = time.time()

        pv_w = 90_000 * max(0.0, math.sin((t % 60) / 60 * math.pi))
        load_w = -(45_000 + 12_000 * math.sin(t / 11.0))

        # Batería simple: descarga si hay déficit, carga si hay excedente.
        net_without_bess_w = pv_w + load_w
        bess_w = 8_000 if net_without_bess_w < -5_000 else -6_000 if net_without_bess_w > 5_000 else 0.0

        # Mantener SoC en rango para la demo.
        if soc_pct <= 12 and bess_w > 0:
            bess_w = 0.0
        if soc_pct >= 92 and bess_w < 0:
            bess_w = 0.0

        soc_pct += (-bess_w / 400_000) * 0.1
        soc_pct = max(5.0, min(98.0, soc_pct))

        send("pv-01", "PV", pv_w)
        send("load-01", "LOAD", load_w)
        send("bess-01", "BESS", bess_w, soc_pct)
        send("grid-01", "GRID", 0.0)

        print(
            f"iter={iteration} pv={pv_w/1000:.1f}kW "
            f"load={load_w/1000:.1f}kW bess={bess_w/1000:.1f}kW soc={soc_pct:.1f}%",
            flush=True,
        )

        time.sleep(PERIOD_S)


if __name__ == "__main__":
    main()
