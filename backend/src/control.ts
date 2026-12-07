import type { Telemetry } from './telemetry.js';

export interface Balance {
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
  voltageSpikes: VoltageSpike[];
  frequencySpikes: FrequencySpike[];
  powerLimitViolations: PowerLimitViolation[];
}

export interface VoltageSpike {
  nodeId: string;
  voltageV: number;
  limitType: 'min' | 'max';
  thresholdV: number;
  measuredAt: string;
}

export interface FrequencySpike {
  nodeId: string;
  frequencyHz: number;
  limitType: 'min' | 'max';
  thresholdHz: number;
  measuredAt: string;
}

export interface PowerLimitViolation {
  nodeId: string;
  pW: number;
  maxPowerW: number;
  measuredAt: string;
}

export type ControlDecision =
  | 'balanced'
  | 'absorb_surplus'
  | 'cover_deficit'
  | 'safe_mode'
  | 'unknown';

export type CommandType =
  | 'NONE'
  | 'CHARGE_BESS'
  | 'DISCHARGE_BESS'
  | 'EXPORT_GRID'
  | 'IMPORT_GRID'
  | 'SHED_NONCRITICAL'
  | 'ENTER_SAFE_MODE';

export type ControlMode = 'automatic' | 'manual';

export interface ControlCommand {
  type: CommandType;
  nodeId: string | null;
  targetPowerW: number;
}

export interface ControlResult {
  siteId: string;
  decision: ControlDecision;
  safe: boolean;
  mode: ControlMode;
  requiresApproval: boolean;
  reason: string;
  command: ControlCommand;
  balance: Balance;
}

export interface ControlState {
  lastDecision?: ControlDecision;
  lastCommand?: ControlCommand;
  lastCommandType?: CommandType;
  lastActionAtMs?: number;
  lastPBalanceW?: number;
}

export const DEADBAND_W = 250;
export const HYSTERESIS_W = 500;
export const MIN_ACTION_INTERVAL_MS = 5_000;
export const SOC_MIN_PCT = 10;
export const SOC_MAX_PCT = 95;
export const MAX_CHARGE_W = 50_000;
export const MAX_DISCHARGE_W = 50_000;
export const STALE_AFTER_MS = 15_000;
export const VOLTAGE_MIN_V = Number(process.env.VOLTAGE_MIN_V ?? 320);
export const VOLTAGE_MAX_V = Number(process.env.VOLTAGE_MAX_V ?? 480);
export const FREQUENCY_MIN_HZ = Number(process.env.FREQUENCY_MIN_HZ ?? 49.5);
export const FREQUENCY_MAX_HZ = Number(process.env.FREQUENCY_MAX_HZ ?? 50.5);
export const POWER_MAX_W = Number(process.env.POWER_MAX_W ?? 500_000);
export const CURRENT_MAX_A = Number(process.env.CURRENT_MAX_A ?? 2_000);
export const TEMPERATURE_MAX_C = Number(process.env.TEMPERATURE_MAX_C ?? 85);

export function computeBalance(siteId: string, nodes: Telemetry[], nowMs = Date.now()): Balance {
  const siteNodes = nodes.filter((node) => node.siteId === siteId);

  let pvW = 0;
  let bessW = 0;
  let loadW = 0;
  let gridW = 0;

  const invalidNodes: string[] = [];
  const staleNodes: string[] = [];
  const voltageSpikes: VoltageSpike[] = [];
  const frequencySpikes: FrequencySpike[] = [];
  const powerLimitViolations: PowerLimitViolation[] = [];

  for (const node of siteNodes) {
    if (node.quality !== 'valid' && node.quality !== 'estimated') {
      invalidNodes.push(node.nodeId);
    }

    const measuredAtMs = Date.parse(node.measuredAt);
    if (Number.isNaN(measuredAtMs) || nowMs - measuredAtMs > STALE_AFTER_MS) {
      staleNodes.push(node.nodeId);
    }

    if (node.voltageV != null) {
      if (node.voltageV > VOLTAGE_MAX_V) {
        voltageSpikes.push({
          nodeId: node.nodeId,
          voltageV: node.voltageV,
          limitType: 'max',
          thresholdV: VOLTAGE_MAX_V,
          measuredAt: node.measuredAt,
        });
      } else if (node.voltageV < VOLTAGE_MIN_V) {
        voltageSpikes.push({
          nodeId: node.nodeId,
          voltageV: node.voltageV,
          limitType: 'min',
          thresholdV: VOLTAGE_MIN_V,
          measuredAt: node.measuredAt,
        });
      }
    }

    if (node.frequencyHz != null) {
      if (node.frequencyHz > FREQUENCY_MAX_HZ) {
        frequencySpikes.push({
          nodeId: node.nodeId,
          frequencyHz: node.frequencyHz,
          limitType: 'max',
          thresholdHz: FREQUENCY_MAX_HZ,
          measuredAt: node.measuredAt,
        });
      } else if (node.frequencyHz < FREQUENCY_MIN_HZ) {
        frequencySpikes.push({
          nodeId: node.nodeId,
          frequencyHz: node.frequencyHz,
          limitType: 'min',
          thresholdHz: FREQUENCY_MIN_HZ,
          measuredAt: node.measuredAt,
        });
      }
    }

    const maxPowerW = node.maxPowerW ?? POWER_MAX_W;
    if (Math.abs(node.pW) > maxPowerW) {
      powerLimitViolations.push({
        nodeId: node.nodeId,
        pW: node.pW,
        maxPowerW,
        measuredAt: node.measuredAt,
      });
    }

    switch (node.nodeType) {
      case 'PV':
        pvW += node.pW;
        break;
      case 'BESS':
        bessW += node.pW;
        break;
      case 'LOAD':
        loadW += node.pW;
        break;
      case 'GRID':
        gridW += node.pW;
        break;
      case 'OTHER':
        break;
    }
  }

  const pBalanceW = pvW + bessW + loadW;
  const totalInjectedW = pvW + bessW + gridW + loadW;
  const latestMeasuredAt = siteNodes
    .map((node) => node.measuredAt)
    .sort()
    .at(-1) ?? null;

  return {
    siteId,
    measuredAt: latestMeasuredAt,
    pvW,
    bessW,
    loadW,
    gridW,
    loadConsumptionW: -loadW,
    pBalanceW,
    totalInjectedW,
    invalidNodes,
    staleNodes,
    voltageSpikes,
    frequencySpikes,
    powerLimitViolations,
  };
}

export function decideControl(
  balance: Balance,
  nodes: Telemetry[],
  state: ControlState = {},
  nowMs = Date.now(),
  mode: ControlMode = 'automatic',
): ControlResult {
  const siteNodes = nodes.filter((node) => node.siteId === balance.siteId);
  const bess = siteNodes.find((node) => node.nodeType === 'BESS');
  const socPct = bess?.socPct ?? null;

  const safe =
    balance.invalidNodes.length === 0 &&
    balance.staleNodes.length === 0 &&
    balance.voltageSpikes.length === 0 &&
    balance.frequencySpikes.length === 0 &&
    balance.powerLimitViolations.length === 0 &&
    siteNodes.length > 0 &&
    (socPct === null || (socPct >= SOC_MIN_PCT && socPct <= SOC_MAX_PCT)) &&
    noTemperatureViolation(siteNodes) &&
    noCurrentViolation(siteNodes);

  if (!safe) {
    return finalizeControl({
      siteId: balance.siteId,
      decision: 'safe_mode',
      safe: false,
      mode,
      reason: `Datos inseguros: invalid=${balance.invalidNodes.join(',') || '-'} stale=${balance.staleNodes.join(',') || '-'} voltage=${formatVoltageSpikes(balance.voltageSpikes)} frequency=${formatFrequencySpikes(balance.frequencySpikes)} power=${formatPowerViolations(balance.powerLimitViolations)} soc=${socPct ?? 'n/a'}`,
      command: { type: 'ENTER_SAFE_MODE', nodeId: null, targetPowerW: 0 },
      balance,
    });
  }

  if (siteNodes.length === 0) {
    return finalizeControl({
      siteId: balance.siteId,
      decision: 'unknown',
      safe: false,
      mode,
      reason: 'No hay telemetría para el sitio.',
      command: { type: 'ENTER_SAFE_MODE', nodeId: null, targetPowerW: 0 },
      balance,
    });
  }

  const surplusThreshold = DEADBAND_W + HYSTERESIS_W;
  const activeSurplus =
    balance.pBalanceW > surplusThreshold ||
    (state.lastDecision === 'absorb_surplus' && balance.pBalanceW > DEADBAND_W);
  const activeDeficit =
    balance.pBalanceW < -surplusThreshold ||
    (state.lastDecision === 'cover_deficit' && balance.pBalanceW < -DEADBAND_W);

  if (!activeSurplus && !activeDeficit) {
    return stabilize(finalizeControl({
      siteId: balance.siteId,
      decision: 'balanced',
      safe: true,
      mode,
      reason: `Balance dentro de histéresis: ±${DEADBAND_W} W base, ±${HYSTERESIS_W} W entrada.`,
      command: { type: 'NONE', nodeId: null, targetPowerW: 0 },
      balance,
    }), state, nowMs);
  }

  if (activeSurplus) {
    const canCharge = socPct === null || socPct < SOC_MAX_PCT;
    const targetPowerW = Math.min(balance.pBalanceW, MAX_CHARGE_W);

    if (canCharge && bess) {
      return stabilize(finalizeControl({
        siteId: balance.siteId,
        decision: 'absorb_surplus',
        safe: true,
        mode,
        reason: `Excedente ${round(balance.pBalanceW)} W; cargar BESS si límites térmicos/físicos lo permiten.`,
        command: { type: 'CHARGE_BESS', nodeId: bess.nodeId, targetPowerW: round(targetPowerW) },
        balance,
      }), state, nowMs);
    }

    return stabilize(finalizeControl({
      siteId: balance.siteId,
      decision: 'absorb_surplus',
      safe: true,
      mode,
      reason: `Excedente ${round(balance.pBalanceW)} W; BESS no puede cargar más, exportar si está permitido.`,
      command: { type: 'EXPORT_GRID', nodeId: null, targetPowerW: round(balance.pBalanceW) },
      balance,
    }), state, nowMs);
  }

  const deficitW = -balance.pBalanceW;
  const canDischarge = socPct === null || socPct > SOC_MIN_PCT;
  const targetPowerW = Math.min(deficitW, MAX_DISCHARGE_W);

  if (canDischarge && bess) {
    return stabilize(finalizeControl({
      siteId: balance.siteId,
      decision: 'cover_deficit',
      safe: true,
      mode,
      reason: `Déficit ${round(deficitW)} W; descargar BESS dentro de límites.`,
      command: { type: 'DISCHARGE_BESS', nodeId: bess.nodeId, targetPowerW: round(targetPowerW) },
      balance,
    }), state, nowMs);
  }

  return stabilize(finalizeControl({
    siteId: balance.siteId,
    decision: 'cover_deficit',
    safe: true,
    mode,
    reason: `Déficit ${round(deficitW)} W; BESS sin margen, importar o reducir carga no crítica.`,
    command: { type: 'IMPORT_GRID', nodeId: null, targetPowerW: round(deficitW) },
    balance,
  }), state, nowMs);
}

function finalizeControl(result: Omit<ControlResult, 'requiresApproval'>): ControlResult {
  return {
    ...result,
    requiresApproval: result.mode === 'manual' && result.safe && result.command.type !== 'NONE' && result.command.type !== 'ENTER_SAFE_MODE',
  };
}

function stabilize(result: ControlResult, state: ControlState, nowMs: number): ControlResult {
  if (!result.safe || result.command.type === 'NONE' || result.command.type === 'ENTER_SAFE_MODE') return result;

  const lastCommandType = state.lastCommandType ?? state.lastCommand?.type;
  const lastActionAtMs = state.lastActionAtMs ?? 0;

  if (
    lastCommandType &&
    lastCommandType !== 'NONE' &&
    lastCommandType !== result.command.type &&
    nowMs - lastActionAtMs < MIN_ACTION_INTERVAL_MS
  ) {
    return {
      ...result,
      command: state.lastCommand ?? result.command,
      reason: `${result.reason} Manteniendo consigna anterior por minActionIntervalMs=${MIN_ACTION_INTERVAL_MS}.`,
    };
  }

  return result;
}

function noTemperatureViolation(nodes: Telemetry[]): boolean {
  return nodes.every((node) => node.temperatureC == null || node.temperatureC <= (node.maxTempC ?? TEMPERATURE_MAX_C));
}

function noCurrentViolation(nodes: Telemetry[]): boolean {
  return nodes.every((node) => node.currentA == null || Math.abs(node.currentA) <= (node.maxCurrentA ?? CURRENT_MAX_A));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatVoltageSpikes(spikes: VoltageSpike[]): string {
  if (spikes.length === 0) return '-';
  return spikes.map((spike) => `${spike.nodeId}:${spike.voltageV}V`).join(',');
}

function formatFrequencySpikes(spikes: FrequencySpike[]): string {
  if (spikes.length === 0) return '-';
  return spikes.map((spike) => `${spike.nodeId}:${spike.frequencyHz}Hz`).join(',');
}

function formatPowerViolations(violations: PowerLimitViolation[]): string {
  if (violations.length === 0) return '-';
  return violations.map((violation) => `${violation.nodeId}:${violation.pW}W>${violation.maxPowerW}W`).join(',');
}
