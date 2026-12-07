import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { z } from 'zod';
import mqtt, { type MqttClient } from 'mqtt';
import {
  computeBalance,
  CURRENT_MAX_A,
  decideControl,
  SOC_MAX_PCT,
  SOC_MIN_PCT,
  STALE_AFTER_MS,
  TEMPERATURE_MAX_C,
  type Balance,
  type ControlCommand,
  type ControlMode,
  type ControlState,
  type PowerLimitViolation,
} from './control.js';
import {
  closeDb,
  getControlMode,
  insertAlert,
  insertCommandApproval,
  insertControlEvent,
  insertTelemetry,
  listAlerts,
  listCommandApprovals,
  listControlEvents,
  listLatestTelemetry,
  listTelemetry,
  listTelemetryAggregates,
  resolveAlert,
  setControlMode,
  type AlertSeverity,
} from './db.js';
import { TelemetrySchema, type Telemetry } from './telemetry.js';
import { modbusConfigFromEnv, startModbusAdapter } from './adapters/modbus.js';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' } });
const port = Number(process.env.PORT ?? 3001);
const latestBySiteAndNode = new Map<string, Telemetry>();
const controlStateBySite = new Map<string, ControlState>();

for (const telemetry of await listLatestTelemetry()) {
  latestBySiteAndNode.set(`${telemetry.siteId}:${telemetry.nodeId}`, telemetry);
}

interface SocketLike {
  send: (data: string) => void;
}

const sockets = new Set<SocketLike>();
let mqttClient: MqttClient | null = null;
let stopModbus: (() => Promise<void>) | null = null;

await app.register(cors, { origin: true });
await app.register(websocket);

app.addHook('onClose', async () => {
  mqttClient?.end(true);
  await stopModbus?.();
  await closeDb();
});

app.get('/api/v1/health', async () => ({
  ok: true,
  service: 'microgrid-backend',
  time: new Date().toISOString(),
}));

app.post('/api/v1/telemetry', async (request, reply) => {
  const parsed = TelemetrySchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.status(400).send({
      ok: false,
      error: 'invalid_telemetry',
      details: parsed.error.issues,
    });
  }

  const result = await ingestTelemetry(parsed.data);

  if (result.duplicate) {
    return reply.status(202).send({
      ok: true,
      duplicate: true,
      message: 'messageId ya procesado; no se duplica telemetría ni evaluación.',
    });
  }

  return reply.status(201).send({
    ok: true,
    duplicate: false,
    balance: result.balance,
    control: result.control,
  });
});

app.get<{ Querystring: { siteId?: string; nodeId?: string; limit?: string; from?: string; to?: string } }>('/api/v1/telemetry', async (request) => {
  const limit = Number(request.query.limit ?? 100);

  return {
    ok: true,
    telemetry: await listTelemetry({
      siteId: request.query.siteId,
      nodeId: request.query.nodeId,
      limit: Number.isFinite(limit) ? limit : 100,
      from: request.query.from,
      to: request.query.to,
    }),
  };
});

app.get('/api/v1/telemetry/latest', async () => ({
  ok: true,
  nodes: [...latestBySiteAndNode.values()],
}));

app.get<{ Querystring: { siteId?: string; nodeId?: string; limit?: string; from?: string; to?: string } }>('/api/v1/telemetry/aggregates', async (request) => {
  const limit = Number(request.query.limit ?? 100);

  return {
    ok: true,
    aggregates: await listTelemetryAggregates({
      siteId: request.query.siteId,
      nodeId: request.query.nodeId,
      limit: Number.isFinite(limit) ? limit : 100,
      from: request.query.from,
      to: request.query.to,
    }),
  };
});

app.get<{ Querystring: { siteId?: string; nodeId?: string; from?: string; to?: string } }>('/api/v1/telemetry/export.csv', async (request, reply) => {
  const telemetry = await listTelemetry({
    siteId: request.query.siteId,
    nodeId: request.query.nodeId,
    from: request.query.from,
    to: request.query.to,
    limit: 1000,
  });

  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', 'attachment; filename="microgrid-telemetry.csv"');
  return toCsv(telemetry);
});

app.get<{ Querystring: { siteId?: string } }>('/api/v1/balance', async (request) => {
  const siteId = request.query.siteId ?? 'site-01';
  const nodes = getLatestNodes(siteId);
  const balance = computeBalance(siteId, nodes);
  const mode = await getControlMode(siteId);
  const previousState = controlStateBySite.get(siteId) ?? {};

  return {
    ok: true,
    balance,
    control: decideControl(balance, nodes, previousState, Date.now(), mode),
    nodes,
  };
});

app.get<{ Querystring: { siteId?: string; limit?: string } }>('/api/v1/events', async (request) => {
  const limit = Number(request.query.limit ?? 100);
  return {
    ok: true,
    events: await listControlEvents(request.query.siteId, Number.isFinite(limit) ? limit : 100),
  };
});

app.get<{ Querystring: { siteId?: string; includeResolved?: string; limit?: string } }>('/api/v1/alerts', async (request) => {
  const limit = Number(request.query.limit ?? 100);
  return {
    ok: true,
    alerts: await listAlerts(request.query.siteId, request.query.includeResolved === 'true', Number.isFinite(limit) ? limit : 100),
  };
});

app.patch<{ Params: { alertId: string }; Body: { actor?: string } }>('/api/v1/alerts/:alertId/resolve', async (request) => {
  const actor = request.body?.actor ?? 'operator';
  const alert = await resolveAlert(request.params.alertId, actor);
  return { ok: true, alert };
});

app.get<{ Querystring: { siteId?: string } }>('/api/v1/control/mode', async (request) => {
  const siteId = request.query.siteId ?? 'site-01';
  return { ok: true, siteId, mode: await getControlMode(siteId) };
});

const ModeBodySchema = z.object({
  siteId: z.string().min(1).default('site-01'),
  mode: z.enum(['automatic', 'manual']),
  actor: z.string().min(1).max(128).default('operator'),
});

app.put('/api/v1/control/mode', async (request, reply) => {
  const parsed = ModeBodySchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.status(400).send({ ok: false, error: 'invalid_mode', details: parsed.error.issues });
  }

  const mode = await setControlMode(parsed.data.siteId, parsed.data.mode as ControlMode, parsed.data.actor);

  await insertControlEvent({
    eventId: randomUUID(),
    siteId: parsed.data.siteId,
    eventType: 'control_mode_change',
    decision: mode,
    safe: true,
    reason: `Modo ${mode}; actor=${parsed.data.actor}. No se envían comandos físicos automáticamente.`,
    commandJson: JSON.stringify({ type: 'NONE', nodeId: null, targetPowerW: 0 }),
    balanceJson: JSON.stringify({}),
    actor: parsed.data.actor,
  });

  broadcast({ type: 'controlMode', data: { siteId: parsed.data.siteId, mode } });

  return { ok: true, siteId: parsed.data.siteId, mode };
});

const ApprovalBodySchema = z.object({
  siteId: z.string().min(1).default('site-01'),
  actor: z.string().min(1).max(128),
  command: z.object({
    type: z.string().min(1),
    nodeId: z.string().nullable(),
    targetPowerW: z.number().finite(),
  }),
  reason: z.string().max(1000).optional(),
  source: z.string().max(128).optional(),
});

app.post('/api/v1/control/approve', async (request, reply) => {
  const parsed = ApprovalBodySchema.safeParse(request.body);

  if (!parsed.success) {
    return reply.status(400).send({ ok: false, error: 'invalid_approval', details: parsed.error.issues });
  }

  const approval = await insertCommandApproval({
    approvalId: randomUUID(),
    siteId: parsed.data.siteId,
    actor: parsed.data.actor,
    command: parsed.data.command as ControlCommand,
    reason: parsed.data.reason,
    source: parsed.data.source,
  });

  await insertControlEvent({
    eventId: randomUUID(),
    siteId: parsed.data.siteId,
    eventType: 'command_approval',
    decision: 'approved',
    safe: true,
    reason: `Consigna aprobada por ${parsed.data.actor}. No se envía orden física automáticamente.`,
    commandJson: JSON.stringify(parsed.data.command),
    balanceJson: JSON.stringify({}),
    actor: parsed.data.actor,
  });

  broadcast({ type: 'approval', data: approval });

  return { ok: true, approval };
});

app.get<{ Querystring: { siteId?: string; limit?: string } }>('/api/v1/control/approvals', async (request) => {
  const limit = Number(request.query.limit ?? 100);
  return {
    ok: true,
    approvals: await listCommandApprovals(request.query.siteId, Number.isFinite(limit) ? limit : 100),
  };
});

app.get('/ws', { websocket: true }, (socket) => {
  sockets.add(socket);
  socket.send(JSON.stringify({ type: 'hello', data: { ok: true } }));

  socket.on('close', () => {
    sockets.delete(socket);
  });

  socket.on('error', () => {
    sockets.delete(socket);
  });
});

app.setErrorHandler((error, _request, reply) => {
  app.log.error(error);
  reply.status(500).send({ ok: false, error: 'internal_error' });
});

await app.listen({ port, host: '0.0.0.0' });
mqttClient = startMqtt();
stopModbus = await startModbusAdapter(modbusConfigFromEnv(), async (telemetry) => {
  await ingestTelemetry(telemetry);
});

function getLatestNodes(siteId: string): Telemetry[] {
  return [...latestBySiteAndNode.values()].filter((node) => node.siteId === siteId);
}

function broadcast(message: unknown): void {
  const payload = JSON.stringify(message);

  for (const socket of sockets) {
    try {
      socket.send(payload);
    } catch {
      sockets.delete(socket);
    }
  }
}

interface IngestResult {
  duplicate: boolean;
  balance?: Balance;
  control?: ReturnType<typeof decideControl>;
}

async function ingestTelemetry(telemetry: Telemetry): Promise<IngestResult> {
  const inserted = await insertTelemetry(telemetry);

  if (!inserted) {
    return { duplicate: true };
  }

  const key = `${telemetry.siteId}:${telemetry.nodeId}`;
  latestBySiteAndNode.set(key, telemetry);

  const siteId = telemetry.siteId;
  const nodes = getLatestNodes(siteId);
  const balance = computeBalance(siteId, nodes);
  const mode = await getControlMode(siteId);
  const previousState = controlStateBySite.get(siteId) ?? {};
  const nowMs = Date.now();
  const control = decideControl(balance, nodes, previousState, nowMs, mode);

  await insertControlEvent({
    eventId: randomUUID(),
    siteId,
    eventType: 'control_evaluation',
    decision: control.decision,
    safe: control.safe,
    reason: control.reason,
    commandJson: JSON.stringify(control.command),
    balanceJson: JSON.stringify(control.balance),
    actor: 'system',
  });

  await persistAlerts(telemetry, balance);

  controlStateBySite.set(siteId, {
    lastDecision: control.decision,
    lastCommand: control.command,
    lastCommandType: control.command.type,
    lastActionAtMs: nowMs,
    lastPBalanceW: balance.pBalanceW,
  });

  broadcast({ type: 'telemetry', data: telemetry });
  broadcast({ type: 'balance', data: balance });
  broadcast({ type: 'control', data: control });
  broadcast({ type: 'alerts', data: await listAlerts(siteId, false, 50) });

  return { duplicate: false, balance, control };
}

function startMqtt(): MqttClient | null {
  const enabled = (process.env.MQTT_ENABLED ?? 'false').toLowerCase() === 'true';
  if (!enabled) return null;

  const url = process.env.MQTT_URL ?? 'mqtt://localhost:1883';
  const topic = process.env.MQTT_TOPIC ?? 'microgrid/+/+/telemetry';
  const client = mqtt.connect(url, {
    clientId: process.env.MQTT_CLIENT_ID ?? `microgrid-backend-${randomUUID()}`,
    reconnectPeriod: Number(process.env.MQTT_RECONNECT_MS ?? 5000),
    clean: true,
  });

  client.on('connect', () => {
    client.subscribe(topic, { qos: 1 }, (error) => {
      if (error) console.warn('MQTT subscribe error', error);
    });
  });

  client.on('message', (receivedTopic, payload) => {
    void handleMqttMessage(receivedTopic, payload);
  });

  client.on('error', (error) => {
    console.warn('MQTT error', error);
  });

  return client;
}

async function handleMqttMessage(topic: string, payload: Buffer): Promise<void> {
  try {
    const raw = JSON.parse(payload.toString('utf8')) as unknown;
    const parsed = TelemetrySchema.safeParse(raw);

    if (!parsed.success) {
      console.warn('MQTT invalid telemetry', { topic, issues: parsed.error.issues });
      return;
    }

    await ingestTelemetry(parsed.data);
  } catch (error) {
    console.warn('MQTT message error', { topic, error });
  }
}

async function persistAlerts(telemetry: Telemetry, balance: Balance): Promise<void> {
  const alerts = deriveAlerts(telemetry, balance);

  for (const alert of alerts) {
    await insertAlert(alert);
  }
}

function deriveAlerts(telemetry: Telemetry, balance: Balance) {
  const base = {
    siteId: telemetry.siteId,
    nodeId: telemetry.nodeId,
    measuredAt: telemetry.measuredAt,
  };
  const alerts: Array<{
    alertId: string;
    siteId: string;
    nodeId: string | null;
    alertType: string;
    severity: AlertSeverity;
    message: string;
    valueJson: string;
    measuredAt: string | null;
  }> = [];

  if (telemetry.quality !== 'valid' && telemetry.quality !== 'estimated') {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: 'INVALID_DATA',
      severity: 'critical',
      message: `Nodo ${telemetry.nodeId} reporta quality=${telemetry.quality}.`,
      valueJson: JSON.stringify({ quality: telemetry.quality }),
    });
  }

  for (const staleNodeId of balance.staleNodes.filter((nodeId) => nodeId === telemetry.nodeId)) {
    alerts.push({
      alertId: randomUUID(),
      siteId: telemetry.siteId,
      nodeId: staleNodeId,
      alertType: 'STALE_NODE',
      severity: 'warning',
      message: `Nodo ${staleNodeId} tiene telemetría stale.`,
      valueJson: JSON.stringify({ measuredAt: telemetry.measuredAt, staleAfterMs: STALE_AFTER_MS }),
      measuredAt: telemetry.measuredAt,
    });
  }

  for (const spike of balance.voltageSpikes.filter((item) => item.nodeId === telemetry.nodeId)) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: spike.limitType === 'max' ? 'VOLTAGE_HIGH' : 'VOLTAGE_LOW',
      severity: 'critical',
      message: `Voltaje ${spike.voltageV}V fuera de rango; límite ${spike.limitType}=${spike.thresholdV}V.`,
      valueJson: JSON.stringify(spike),
    });
  }

  for (const spike of balance.frequencySpikes.filter((item) => item.nodeId === telemetry.nodeId)) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: spike.limitType === 'max' ? 'FREQUENCY_HIGH' : 'FREQUENCY_LOW',
      severity: 'critical',
      message: `Frecuencia ${spike.frequencyHz}Hz fuera de rango; límite ${spike.limitType}=${spike.thresholdHz}Hz.`,
      valueJson: JSON.stringify(spike),
    });
  }

  for (const violation of balance.powerLimitViolations.filter((item: PowerLimitViolation) => item.nodeId === telemetry.nodeId)) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: 'OVERPOWER',
      severity: 'critical',
      message: `Potencia ${violation.pW}W excede límite ${violation.maxPowerW}W.`,
      valueJson: JSON.stringify(violation),
    });
  }

  if (telemetry.socPct != null && telemetry.socPct < SOC_MIN_PCT) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: 'SOC_LOW',
      severity: 'warning',
      message: `BESS SoC bajo: ${telemetry.socPct}%.`,
      valueJson: JSON.stringify({ socPct: telemetry.socPct, thresholdPct: SOC_MIN_PCT }),
    });
  }

  if (telemetry.socPct != null && telemetry.socPct > SOC_MAX_PCT) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: 'SOC_HIGH',
      severity: 'warning',
      message: `BESS SoC alto: ${telemetry.socPct}%.`,
      valueJson: JSON.stringify({ socPct: telemetry.socPct, thresholdPct: SOC_MAX_PCT }),
    });
  }

  if (telemetry.currentA != null && Math.abs(telemetry.currentA) > (telemetry.maxCurrentA ?? CURRENT_MAX_A)) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: 'OVERCURRENT',
      severity: 'critical',
      message: `Corriente ${telemetry.currentA}A excede límite.`,
      valueJson: JSON.stringify({ currentA: telemetry.currentA }),
    });
  }

  if (telemetry.temperatureC != null && telemetry.temperatureC > (telemetry.maxTempC ?? TEMPERATURE_MAX_C)) {
    alerts.push({
      ...base,
      alertId: randomUUID(),
      alertType: 'THERMAL',
      severity: 'critical',
      message: `Temperatura ${telemetry.temperatureC}C excede límite.`,
      valueJson: JSON.stringify({ temperatureC: telemetry.temperatureC }),
    });
  }

  return alerts;
}

function toCsv(telemetry: Telemetry[]): string {
  const header = [
    'messageId',
    'siteId',
    'nodeId',
    'nodeType',
    'measuredAt',
    'sequence',
    'pW',
    'voltageV',
    'currentA',
    'frequencyHz',
    'socPct',
    'quality',
    'temperatureC',
  ];

  const rows = telemetry.map((item) => [
    item.messageId,
    item.siteId,
    item.nodeId,
    item.nodeType,
    item.measuredAt,
    item.sequence ?? '',
    item.pW,
    item.voltageV ?? '',
    item.currentA ?? '',
    item.frequencyHz ?? '',
    item.socPct ?? '',
    item.quality,
    item.temperatureC ?? '',
  ].map(csvEscape).join(','));

  return [header.join(','), ...rows].join('\n');
}

function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}
