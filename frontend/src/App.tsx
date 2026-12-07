import { useEffect, useMemo, useState } from 'react';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';
const WS_URL = import.meta.env.VITE_WS_URL ?? 'ws://localhost:3001/ws';

type ControlMode = 'automatic' | 'manual';
type RangeKey = '1h' | '24h' | '7d' | 'all';

interface Telemetry {
  messageId: string;
  siteId: string;
  nodeId: string;
  nodeType: string;
  measuredAt: string;
  pW: number;
  voltageV?: number | null;
  currentA?: number | null;
  frequencyHz?: number | null;
  socPct?: number | null;
  quality: string;
  temperatureC?: number | null;
}

interface Balance {
  siteId: string;
  measuredAt: string | null;
  pvW: number;
  bessW: number;
  loadW: number;
  gridW: number;
  loadConsumptionW: number;
  pBalanceW: number;
  totalInjectedW: number;
  invalidNodes: string[];
  staleNodes: string[];
  voltageSpikes: unknown[];
  frequencySpikes: unknown[];
  powerLimitViolations: unknown[];
}

interface ControlResult {
  decision: string;
  safe: boolean;
  mode: ControlMode;
  requiresApproval: boolean;
  reason: string;
  command: {
    type: string;
    nodeId: string | null;
    targetPowerW: number;
  };
}

interface ControlEvent {
  id: number;
  eventId: string;
  siteId: string;
  eventType: string;
  decision: string;
  safe: boolean;
  reason: string;
  actor?: string;
  createdAt: string;
}

interface AlertItem {
  alertId: string;
  siteId: string;
  nodeId?: string | null;
  alertType: string;
  severity: string;
  message: string;
  createdAt: string;
}

interface Aggregate {
  bucket: string;
  siteId: string;
  nodeId: string;
  avgPW: number | null;
  minPW: number | null;
  maxPW: number | null;
  avgVoltageV: number | null;
  avgFrequencyHz: number | null;
  avgSocPct: number | null;
  sampleCount: number;
}

export default function App() {
  const [nodes, setNodes] = useState<Telemetry[]>([]);
  const [telemetry, setTelemetry] = useState<Telemetry[]>([]);
  const [aggregates, setAggregates] = useState<Aggregate[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [control, setControl] = useState<ControlResult | null>(null);
  const [events, setEvents] = useState<ControlEvent[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [connected, setConnected] = useState(false);
  const [siteId] = useState('site-01');
  const [actor, setActor] = useState('operator');
  const [range, setRange] = useState<RangeKey>('24h');
  const [mode, setMode] = useState<ControlMode>('automatic');

  useEffect(() => {
    void refresh();
    void loadHistory();
    void loadAggregates();
    void loadMode();

    const socket = new WebSocket(WS_URL);

    socket.onopen = () => setConnected(true);
    socket.onclose = () => setConnected(false);
    socket.onerror = () => setConnected(false);

    socket.onmessage = (message) => {
      const event = JSON.parse(message.data) as { type: string; data: unknown };

      if (event.type === 'telemetry') {
        const item = event.data as Telemetry;
        setNodes((current) => upsertNode(current, item));
        setTelemetry((current) => [item, ...current.filter((x) => x.messageId !== item.messageId)].slice(0, 500));
      }

      if (event.type === 'balance') setBalance(event.data as Balance);
      if (event.type === 'control') {
        const controlEvent = event.data as ControlResult;
        setControl(controlEvent);
        setMode(controlEvent.mode);
        void loadEvents();
      }
      if (event.type === 'alerts') setAlerts(event.data as AlertItem[]);
      if (event.type === 'controlMode') {
        const modeEvent = event.data as { mode: ControlMode };
        setMode(modeEvent.mode);
      }
    };

    return () => socket.close();
  }, []);

  useEffect(() => {
    void loadHistory();
    void loadAggregates();
  }, [range]);

  const sortedNodes = useMemo(() => [...nodes].sort((a, b) => a.nodeId.localeCompare(b.nodeId)), [nodes]);
  const sortedTelemetry = useMemo(() => [...telemetry].sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt)), [telemetry]);
  const csvUrl = `${API_URL}/api/v1/telemetry/export.csv?siteId=${encodeURIComponent(siteId)}&from=${encodeURIComponent(rangeFrom(range))}`;

  async function refresh() {
    const [balanceResponse, eventsResponse, alertsResponse] = await Promise.all([
      fetch(`${API_URL}/api/v1/balance?siteId=${siteId}`),
      fetch(`${API_URL}/api/v1/events?siteId=${siteId}&limit=50`),
      fetch(`${API_URL}/api/v1/alerts?siteId=${siteId}&limit=50`),
    ]);

    const balanceJson = (await balanceResponse.json()) as { balance: Balance; control: ControlResult; nodes: Telemetry[] };
    const eventsJson = (await eventsResponse.json()) as { events: ControlEvent[] };
    const alertsJson = (await alertsResponse.json()) as { alerts: AlertItem[] };

    setBalance(balanceJson.balance);
    setControl(balanceJson.control);
    setNodes(balanceJson.nodes);
    setEvents(eventsJson.events);
    setAlerts(alertsJson.alerts);
  }

  async function loadHistory() {
    const from = rangeFrom(range);
    const response = await fetch(`${API_URL}/api/v1/telemetry?siteId=${siteId}&limit=500${from ? `&from=${encodeURIComponent(from)}` : ''}`);
    const json = (await response.json()) as { telemetry: Telemetry[] };
    setTelemetry(json.telemetry);
  }

  async function loadAggregates() {
    const from = rangeFrom(range);
    const response = await fetch(`${API_URL}/api/v1/telemetry/aggregates?siteId=${siteId}&limit=100${from ? `&from=${encodeURIComponent(from)}` : ''}`);
    const json = (await response.json()) as { aggregates: Aggregate[] };
    setAggregates(json.aggregates);
  }

  async function loadEvents() {
    const response = await fetch(`${API_URL}/api/v1/events?siteId=${siteId}&limit=50`);
    const json = (await response.json()) as { events: ControlEvent[] };
    setEvents(json.events);
  }

  async function loadMode() {
    const response = await fetch(`${API_URL}/api/v1/control/mode?siteId=${siteId}`);
    const json = (await response.json()) as { mode: ControlMode };
    setMode(json.mode);
  }

  async function changeMode(nextMode: ControlMode) {
    await fetch(`${API_URL}/api/v1/control/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteId, mode: nextMode, actor }),
    });
    setMode(nextMode);
  }

  async function approveCommand() {
    if (!control) return;
    await fetch(`${API_URL}/api/v1/control/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteId,
        actor,
        command: control.command,
        reason: 'Aprobación manual desde dashboard',
        source: 'frontend',
      }),
    });
    await loadEvents();
  }

  async function resolveAlert(alertId: string) {
    await fetch(`${API_URL}/api/v1/alerts/${alertId}/resolve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor }),
    });
    await refresh();
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Microgrid OS</p>
          <h1>Gestión energética inteligente</h1>
          <p className="subtitle">Balance neto, batería, red principal, alertas, histórico y auditoría en tiempo real.</p>
        </div>
        <div className={connected ? 'status online' : 'status offline'}>
          {connected ? 'WebSocket conectado' : 'WebSocket desconectado'}
        </div>
      </header>

      <section className="toolbar">
        <label>
          Actor
          <input value={actor} onChange={(event) => setActor(event.target.value)} />
        </label>
        <label>
          Rango
          <select value={range} onChange={(event) => setRange(event.target.value as RangeKey)}>
            <option value="1h">1h</option>
            <option value="24h">24h</option>
            <option value="7d">7d</option>
            <option value="all">todo</option>
          </select>
        </label>
        <div className="mode-controls">
          <button className={mode === 'automatic' ? 'active' : ''} onClick={() => void changeMode('automatic')}>Automático</button>
          <button className={mode === 'manual' ? 'active' : ''} onClick={() => void changeMode('manual')}>Manual</button>
        </div>
        <a className="button" href={csvUrl}>Exportar CSV</a>
      </section>

      <section className="grid">
        <Metric title="Balance microrred" value={formatW(balance?.pBalanceW)} hint="PV + BESS + carga" tone={toneForPower(balance?.pBalanceW)} />
        <Metric title="Generación PV" value={formatW(balance?.pvW)} hint="Inyección solar" tone="positive" />
        <Metric title="Carga" value={formatW(balance?.loadConsumptionW)} hint="Consumo actual" tone="neutral" />
        <Metric title="BESS" value={formatW(balance?.bessW)} hint="+ descarga / - carga" tone={toneForPower(balance?.bessW)} />
        <Metric title="Red principal" value={formatW(balance?.gridW)} hint="+ importa / - exporta" tone="neutral" />
        <Metric title="Decisión" value={control?.decision ?? 'unknown'} hint={`${mode} · ${control?.safe ? 'SAFE' : 'UNSAFE'}`} tone={control?.safe ? 'positive' : 'negative'} />
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Consigna sugerida</h2>
          <span className={control?.safe ? 'pill safe' : 'pill unsafe'}>{control?.safe ? 'SAFE' : 'UNSAFE'}</span>
        </div>
        <p className="reason">{control?.reason ?? 'Esperando telemetría...'}</p>
        <pre>{JSON.stringify(control?.command ?? { type: 'NONE', targetPowerW: 0 }, null, 2)}</pre>
        {control?.requiresApproval && (
          <button className="approve" onClick={() => void approveCommand()}>
            Aprobar consigna como {actor || 'operator'}
          </button>
        )}
        <p className="muted">Modo manual/automático no envía órdenes físicas; la aprobación queda auditada.</p>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Gráfica rápida</h2>
          <span className="muted">{sortedTelemetry.length} puntos</span>
        </div>
        <Sparkline points={sortedTelemetry} field="pW" label="Potencia W" />
        <Sparkline points={sortedTelemetry} field="voltageV" label="Voltaje V" />
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Alertas</h2>
          <span className="muted">{alerts.length} activas</span>
        </div>
        <div className="events">
          {alerts.map((alert) => (
            <article key={alert.alertId} className={`event severity-${alert.severity}`}>
              <div>
                <strong>{alert.alertType}</strong>
                <span>{alert.severity}</span>
              </div>
              <p>{alert.message}</p>
              <small>{alert.nodeId ?? 'site'} · {new Date(alert.createdAt).toLocaleString()}</small>
              <button onClick={() => void resolveAlert(alert.alertId)}>Resolver</button>
            </article>
          ))}
          {alerts.length === 0 && <p className="empty">Sin alertas activas.</p>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Nodos</h2>
          <span className="muted">{sortedNodes.length} activos</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nodo</th>
                <th>Tipo</th>
                <th>Potencia</th>
                <th>V</th>
                <th>A</th>
                <th>Hz</th>
                <th>SoC</th>
                <th>Temp</th>
                <th>Calidad</th>
                <th>Medido</th>
              </tr>
            </thead>
            <tbody>
              {sortedNodes.map((node) => (
                <tr key={`${node.siteId}:${node.nodeId}`}>
                  <td>{node.nodeId}</td>
                  <td>{node.nodeType}</td>
                  <td>{formatW(node.pW)}</td>
                  <td>{formatNumber(node.voltageV)}</td>
                  <td>{formatNumber(node.currentA)}</td>
                  <td>{formatNumber(node.frequencyHz)}</td>
                  <td>{node.socPct == null ? '-' : `${formatNumber(node.socPct)}%`}</td>
                  <td>{node.temperatureC == null ? '-' : `${formatNumber(node.temperatureC)}C`}</td>
                  <td>{node.quality}</td>
                  <td>{new Date(node.measuredAt).toLocaleTimeString()}</td>
                </tr>
              ))}
              {sortedNodes.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty">Sin telemetría. Ejecuta el simulador.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Agregados 1 min</h2>
          <span className="muted">TimescaleDB</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bucket</th>
                <th>Nodo</th>
                <th>Avg W</th>
                <th>Min W</th>
                <th>Max W</th>
                <th>Avg V</th>
                <th>Avg Hz</th>
                <th>Avg SoC</th>
                <th>Samples</th>
              </tr>
            </thead>
            <tbody>
              {aggregates.slice(0, 30).map((item) => (
                <tr key={`${item.bucket}:${item.nodeId}`}>
                  <td>{new Date(item.bucket).toLocaleString()}</td>
                  <td>{item.nodeId}</td>
                  <td>{formatNumber(item.avgPW)}</td>
                  <td>{formatNumber(item.minPW)}</td>
                  <td>{formatNumber(item.maxPW)}</td>
                  <td>{formatNumber(item.avgVoltageV)}</td>
                  <td>{formatNumber(item.avgFrequencyHz)}</td>
                  <td>{formatNumber(item.avgSocPct)}</td>
                  <td>{item.sampleCount}</td>
                </tr>
              ))}
              {aggregates.length === 0 && <tr><td colSpan={9} className="empty">Sin agregados todavía.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Histórico raw</h2>
          <span className="muted">{telemetry.length} registros</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>messageId</th>
                <th>Nodo</th>
                <th>Tipo</th>
                <th>Potencia</th>
                <th>V</th>
                <th>Hz</th>
                <th>SoC</th>
                <th>Calidad</th>
                <th>Medido</th>
              </tr>
            </thead>
            <tbody>
              {sortedTelemetry.slice(-50).reverse().map((item) => (
                <tr key={item.messageId}>
                  <td>{item.messageId}</td>
                  <td>{item.nodeId}</td>
                  <td>{item.nodeType}</td>
                  <td>{formatW(item.pW)}</td>
                  <td>{formatNumber(item.voltageV)}</td>
                  <td>{formatNumber(item.frequencyHz)}</td>
                  <td>{item.socPct == null ? '-' : formatNumber(item.socPct)}</td>
                  <td>{item.quality}</td>
                  <td>{new Date(item.measuredAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Auditoría</h2>
          <span className="muted">últimos eventos</span>
        </div>
        <div className="events">
          {events.slice(0, 20).map((event) => (
            <article key={event.eventId} className="event">
              <div>
                <strong>{event.decision}</strong>
                <span>{event.eventType}</span>
              </div>
              <p>{event.reason}</p>
              <small>{event.actor ?? 'system'} · {new Date(event.createdAt).toLocaleString()}</small>
            </article>
          ))}
          {events.length === 0 && <p className="empty">Sin eventos registrados.</p>}
        </div>
      </section>
    </main>
  );
}

function Metric({ title, value, hint, tone }: { title: string; value: string; hint: string; tone: string }) {
  return (
    <article className={`metric ${tone}`}>
      <p>{title}</p>
      <strong>{value}</strong>
      <span>{hint}</span>
    </article>
  );
}

function Sparkline({ points, field, label }: { points: Telemetry[]; field: keyof Telemetry; label: string }) {
  const values = points
    .map((point) => point[field])
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));

  if (values.length < 2) return <p className="empty">Sin puntos para {label}.</p>;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || 1;
  const width = 720;
  const height = 140;
  const path = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / spread) * height;
    return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(' ');

  return (
    <div className="sparkline">
      <strong>{label}</strong>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <path d={path} fill="none" stroke="currentColor" strokeWidth="3" />
      </svg>
      <span>min {formatNumber(min)} · max {formatNumber(max)}</span>
    </div>
  );
}

function upsertNode(current: Telemetry[], next: Telemetry): Telemetry[] {
  const key = `${next.siteId}:${next.nodeId}`;
  const filtered = current.filter((node) => `${node.siteId}:${node.nodeId}` !== key);
  return [...filtered, next];
}

function rangeFrom(range: RangeKey): string {
  const now = Date.now();
  if (range === '1h') return new Date(now - 60 * 60 * 1000).toISOString();
  if (range === '24h') return new Date(now - 24 * 60 * 60 * 1000).toISOString();
  if (range === '7d') return new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  return '';
}

function formatW(value?: number | null): string {
  if (value == null || Number.isNaN(value)) return '-';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)} MW`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)} kW`;
  return `${value.toFixed(0)} W`;
}

function formatNumber(value?: number | null): string {
  if (value == null || Number.isNaN(value)) return '-';
  return value.toFixed(1);
}

function toneForPower(value?: number | null): string {
  if (value == null || Math.abs(value) < 250) return 'neutral';
  return value > 0 ? 'positive' : 'negative';
}
