import { Pool } from 'pg';
import type { ControlCommand, ControlMode } from './control.js';
import type { Telemetry } from './telemetry.js';

const connectionString = process.env.DATABASE_URL ?? 'postgres://microgrid:microgrid@localhost:5432/microgrid';

export const pool = new Pool({
  connectionString,
  max: Number(process.env.DATABASE_POOL_MAX ?? 10),
  idleTimeoutMillis: Number(process.env.DATABASE_IDLE_TIMEOUT_MS ?? 30_000),
});

pool.on('error', (error) => {
  console.error('PostgreSQL pool error', error);
});

export async function closeDb(): Promise<void> {
  await pool.end();
}

export async function insertTelemetry(telemetry: Telemetry): Promise<boolean> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const messageResult = await client.query<{ message_id: string }>(
      `
      INSERT INTO message_ids (message_id, site_id, node_id, measured_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (message_id) DO NOTHING
      RETURNING message_id
    `,
      [telemetry.messageId, telemetry.siteId, telemetry.nodeId, telemetry.measuredAt],
    );

    if (messageResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return false;
    }

    await client.query(
      `
      INSERT INTO telemetry (
        message_id, site_id, node_id, node_type, measured_at, sequence,
        p_w, voltage_v, current_a, frequency_hz, soc_pct, quality,
        temperature_c, max_power_w, max_current_a, max_temp_c, payload_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)
    `,
      [
        telemetry.messageId,
        telemetry.siteId,
        telemetry.nodeId,
        telemetry.nodeType,
        telemetry.measuredAt,
        telemetry.sequence ?? null,
        telemetry.pW,
        telemetry.voltageV ?? null,
        telemetry.currentA ?? null,
        telemetry.frequencyHz ?? null,
        telemetry.socPct ?? null,
        telemetry.quality,
        telemetry.temperatureC ?? null,
        telemetry.maxPowerW ?? null,
        telemetry.maxCurrentA ?? null,
        telemetry.maxTempC ?? null,
        JSON.stringify(telemetry),
      ],
    );

    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export interface ListTelemetryOptions {
  siteId?: string;
  nodeId?: string;
  limit?: number;
  from?: string;
  to?: string;
}

export async function listTelemetry(options: ListTelemetryOptions = {}): Promise<Telemetry[]> {
  const boundedLimit = Math.max(1, Math.min(options.limit ?? 100, 1000));
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (options.siteId) {
    params.push(options.siteId);
    where.push(`site_id = $${params.length}`);
  }

  if (options.nodeId) {
    params.push(options.nodeId);
    where.push(`node_id = $${params.length}`);
  }

  if (options.from) {
    params.push(options.from);
    where.push(`measured_at >= $${params.length}`);
  }

  if (options.to) {
    params.push(options.to);
    where.push(`measured_at <= $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  params.push(boundedLimit);

  const result = await pool.query<{ payload_json: Telemetry }>(
    `
    SELECT payload_json
    FROM telemetry
    ${whereSql}
    ORDER BY measured_at DESC, id DESC
    LIMIT $${params.length}
  `,
    params,
  );

  return result.rows.map((row) => row.payload_json);
}

export async function listLatestTelemetry(): Promise<Telemetry[]> {
  const result = await pool.query<{ payload_json: Telemetry }>(
    `
    WITH ranked AS (
      SELECT
        payload_json,
        ROW_NUMBER() OVER (
          PARTITION BY site_id, node_id
          ORDER BY measured_at DESC, id DESC
        ) AS rn
      FROM telemetry
    )
    SELECT payload_json
    FROM ranked
    WHERE rn = 1
  `,
  );

  return result.rows.map((row) => row.payload_json);
}

export interface TelemetryAggregate {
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

export async function listTelemetryAggregates(options: ListTelemetryOptions = {}): Promise<TelemetryAggregate[]> {
  const boundedLimit = Math.max(1, Math.min(options.limit ?? 100, 1000));
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (options.siteId) {
    params.push(options.siteId);
    where.push(`site_id = $${params.length}`);
  }

  if (options.nodeId) {
    params.push(options.nodeId);
    where.push(`node_id = $${params.length}`);
  }

  if (options.from) {
    params.push(options.from);
    where.push(`bucket >= $${params.length}`);
  }

  if (options.to) {
    params.push(options.to);
    where.push(`bucket <= $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  params.push(boundedLimit);

  const result = await pool.query<TelemetryAggregate>(
    `
    SELECT
      bucket, site_id AS "siteId", node_id AS "nodeId",
      avg_p_w AS "avgPW", min_p_w AS "minPW", max_p_w AS "maxPW",
      avg_voltage_v AS "avgVoltageV", avg_frequency_hz AS "avgFrequencyHz",
      avg_soc_pct AS "avgSocPct", sample_count::int AS "sampleCount"
    FROM telemetry_1min
    ${whereSql}
    ORDER BY bucket DESC, site_id, node_id
    LIMIT $${params.length}
  `,
    params,
  );

  return result.rows;
}

export interface ControlEventInput {
  eventId: string;
  siteId: string;
  eventType: string;
  decision: string;
  safe: boolean;
  reason: string;
  commandJson: string;
  balanceJson: string;
  actor?: string;
}

export async function insertControlEvent(event: ControlEventInput): Promise<void> {
  await pool.query(
    `
    INSERT INTO control_events (
      event_id, site_id, event_type, decision, safe, reason, command_json, balance_json, actor
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)
  `,
    [
      event.eventId,
      event.siteId,
      event.eventType,
      event.decision,
      event.safe,
      event.reason,
      event.commandJson,
      event.balanceJson,
      event.actor ?? 'system',
    ],
  );
}

export async function listControlEvents(siteId?: string, limit = 100): Promise<unknown[]> {
  const boundedLimit = Math.max(1, Math.min(limit, 500));
  const params: Array<string | number> = [];
  let whereSql = '';

  if (siteId) {
    params.push(siteId);
    whereSql = `WHERE site_id = $${params.length}`;
  }

  params.push(boundedLimit);

  const result = await pool.query(
    `
    SELECT id, event_id AS "eventId", site_id AS "siteId", event_type AS "eventType",
           decision, safe, reason, command_json AS "commandJson", balance_json AS "balanceJson",
           actor, created_at AS "createdAt"
    FROM control_events
    ${whereSql}
    ORDER BY id DESC
    LIMIT $${params.length}
  `,
    params,
  );

  return result.rows;
}

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface AlertInput {
  alertId: string;
  siteId: string;
  nodeId: string | null;
  alertType: string;
  severity: AlertSeverity;
  message: string;
  valueJson: string;
  measuredAt: string | null;
}

export async function insertAlert(alert: AlertInput): Promise<void> {
  await pool.query(
    `
    INSERT INTO alerts (
      alert_id, site_id, node_id, alert_type, severity, message, value_json, measured_at
    )
    SELECT $1, $2, $3, $4, $5, $6, $7::jsonb, $8
    WHERE NOT EXISTS (
      SELECT 1 FROM alerts
      WHERE site_id = $2
        AND COALESCE(node_id, '') = COALESCE($3, '')
        AND alert_type = $4
        AND resolved_at IS NULL
    )
  `,
    [
      alert.alertId,
      alert.siteId,
      alert.nodeId,
      alert.alertType,
      alert.severity,
      alert.message,
      alert.valueJson,
      alert.measuredAt,
    ],
  );
}

export async function listAlerts(siteId?: string, includeResolved = false, limit = 100): Promise<unknown[]> {
  const boundedLimit = Math.max(1, Math.min(limit, 500));
  const where: string[] = [];
  const params: Array<string | number | boolean> = [];

  if (siteId) {
    params.push(siteId);
    where.push(`site_id = $${params.length}`);
  }

  if (!includeResolved) {
    where.push('resolved_at IS NULL');
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  params.push(boundedLimit);

  const result = await pool.query(
    `
    SELECT id, alert_id AS "alertId", site_id AS "siteId", node_id AS "nodeId",
           alert_type AS "alertType", severity, message, value_json AS "valueJson",
           measured_at AS "measuredAt", created_at AS "createdAt", resolved_at AS "resolvedAt"
    FROM alerts
    ${whereSql}
    ORDER BY created_at DESC, id DESC
    LIMIT $${params.length}
  `,
    params,
  );

  return result.rows;
}

export async function resolveAlert(alertId: string, actor: string): Promise<unknown | null> {
  const result = await pool.query(
    `
    UPDATE alerts
    SET resolved_at = now(), resolved_by = $2
    WHERE alert_id = $1 AND resolved_at IS NULL
    RETURNING id, alert_id AS "alertId", site_id AS "siteId", alert_type AS "alertType",
              resolved_at AS "resolvedAt", resolved_by AS "resolvedBy"
  `,
    [alertId, actor],
  );

  return result.rows[0] ?? null;
}

export async function getControlMode(siteId: string): Promise<ControlMode> {
  const result = await pool.query<{ mode: ControlMode }>(
    `SELECT mode FROM control_modes WHERE site_id = $1`,
    [siteId],
  );

  return result.rows[0]?.mode ?? 'automatic';
}

export async function setControlMode(siteId: string, mode: ControlMode, actor: string): Promise<ControlMode> {
  await pool.query(
    `
    INSERT INTO control_modes (site_id, mode, updated_by, updated_at)
    VALUES ($1, $2, $3, now())
    ON CONFLICT (site_id)
    DO UPDATE SET mode = EXCLUDED.mode, updated_by = EXCLUDED.updated_by, updated_at = now()
  `,
    [siteId, mode, actor],
  );

  return mode;
}

export interface CommandApprovalInput {
  approvalId: string;
  siteId: string;
  actor: string;
  command: ControlCommand;
  reason?: string;
  source?: string;
}

export async function insertCommandApproval(input: CommandApprovalInput): Promise<unknown> {
  const result = await pool.query(
    `
    INSERT INTO command_approvals (
      approval_id, site_id, actor, command_json, approved, reason, source
    ) VALUES ($1, $2, $3, $4::jsonb, true, $5, $6)
    RETURNING id, approval_id AS "approvalId", site_id AS "siteId", actor,
              command_json AS "commandJson", approved, reason, source, created_at AS "createdAt"
  `,
    [
      input.approvalId,
      input.siteId,
      input.actor,
      JSON.stringify(input.command),
      input.reason ?? null,
      input.source ?? 'frontend',
    ],
  );

  return result.rows[0];
}

export async function listCommandApprovals(siteId?: string, limit = 100): Promise<unknown[]> {
  const boundedLimit = Math.max(1, Math.min(limit, 500));
  const params: Array<string | number> = [];
  let whereSql = '';

  if (siteId) {
    params.push(siteId);
    whereSql = `WHERE site_id = $${params.length}`;
  }

  params.push(boundedLimit);

  const result = await pool.query(
    `
    SELECT id, approval_id AS "approvalId", site_id AS "siteId", actor,
           command_json AS "commandJson", approved, reason, source, created_at AS "createdAt"
    FROM command_approvals
    ${whereSql}
    ORDER BY id DESC
    LIMIT $${params.length}
  `,
    params,
  );

  return result.rows;
}
