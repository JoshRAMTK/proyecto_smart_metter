CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;

CREATE TABLE IF NOT EXISTS message_ids (
  message_id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  measured_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS telemetry (
  id BIGSERIAL,
  message_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  node_type TEXT NOT NULL,
  measured_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sequence BIGINT,
  p_w DOUBLE PRECISION NOT NULL,
  voltage_v DOUBLE PRECISION,
  current_a DOUBLE PRECISION,
  frequency_hz DOUBLE PRECISION,
  soc_pct DOUBLE PRECISION,
  quality TEXT NOT NULL DEFAULT 'valid',
  temperature_c DOUBLE PRECISION,
  max_power_w DOUBLE PRECISION,
  max_current_a DOUBLE PRECISION,
  max_temp_c DOUBLE PRECISION,
  payload_json JSONB NOT NULL,
  PRIMARY KEY (measured_at, id)
);

SELECT create_hypertable('telemetry', 'measured_at', if_not_exists => TRUE);

CREATE INDEX IF NOT EXISTS idx_telemetry_node_time
  ON telemetry (node_id, measured_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_site_time
  ON telemetry (site_id, measured_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_message_id
  ON telemetry (message_id);

CREATE TABLE IF NOT EXISTS control_events (
  id BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  site_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  decision TEXT NOT NULL,
  safe BOOLEAN NOT NULL,
  reason TEXT NOT NULL,
  command_json JSONB NOT NULL,
  balance_json JSONB NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_control_events_site_time
  ON control_events (site_id, created_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id BIGSERIAL PRIMARY KEY,
  alert_id TEXT NOT NULL UNIQUE,
  site_id TEXT NOT NULL,
  node_id TEXT,
  alert_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  value_json JSONB NOT NULL,
  measured_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_alerts_site_unresolved
  ON alerts (site_id, resolved_at, created_at DESC);

CREATE TABLE IF NOT EXISTS control_modes (
  site_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('automatic', 'manual')),
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS command_approvals (
  id BIGSERIAL PRIMARY KEY,
  approval_id TEXT NOT NULL UNIQUE,
  site_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  command_json JSONB NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT true,
  reason TEXT,
  source TEXT NOT NULL DEFAULT 'frontend',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_command_approvals_site_time
  ON command_approvals (site_id, created_at DESC);

CREATE MATERIALIZED VIEW IF NOT EXISTS telemetry_1min
WITH (timescaledb.continuous) AS
SELECT
  time_bucket(INTERVAL '1 minute', measured_at) AS bucket,
  site_id,
  node_id,
  avg(p_w) AS avg_p_w,
  min(p_w) AS min_p_w,
  max(p_w) AS max_p_w,
  avg(voltage_v) AS avg_voltage_v,
  avg(frequency_hz) AS avg_frequency_hz,
  avg(soc_pct) AS avg_soc_pct,
  count(*) AS sample_count
FROM telemetry
GROUP BY bucket, site_id, node_id
WITH NO DATA;

SELECT add_continuous_aggregate_policy(
  'telemetry_1min',
  start_offset => INTERVAL '1 day',
  end_offset => INTERVAL '1 minute',
  schedule_interval => INTERVAL '1 minute',
  if_not_exists => TRUE
);

SELECT add_retention_policy('telemetry', INTERVAL '90 days', if_not_exists => TRUE);
