import { randomUUID } from 'node:crypto';
import modbusSerial from 'modbus-serial';
import type { Telemetry } from '../telemetry.js';

interface ModbusRegisters {
  data: number[];
}

interface ModbusRTUClient {
  connectTCP: (host: string, options: { port: number }) => Promise<void>;
  setID: (unitId: number) => void;
  setTimeout: (timeoutMs: number) => void;
  readInputRegisters: (registerStart: number, registerCount: number) => Promise<ModbusRegisters>;
  readHoldingRegisters: (registerStart: number, registerCount: number) => Promise<ModbusRegisters>;
  close: (callback?: () => void) => void;
}

type ModbusRTUConstructor = new (port?: unknown) => ModbusRTUClient;

const modbusSerialModule = modbusSerial as unknown;
const ModbusRTU = (modbusSerialModule as { default?: ModbusRTUConstructor }).default ??
  (modbusSerialModule as ModbusRTUConstructor);

export type ModbusNodeType = 'PV' | 'BESS' | 'LOAD' | 'GRID' | 'OTHER';

export interface ModbusAdapterConfig {
  enabled: boolean;
  host: string;
  port: number;
  unitId: number;
  nodeId: string;
  siteId: string;
  nodeType: ModbusNodeType;
  pollIntervalMs: number;
  registerStart: number;
  registerCount: number;
  registerType: 'holding' | 'input';
  pWRegister?: number;
  voltageVRegister?: number;
  currentARegister?: number;
  frequencyHzRegister?: number;
  socPctRegister?: number;
  temperatureCRegister?: number;
  pWScale: number;
  voltageVScale: number;
  currentAScale: number;
  frequencyHzScale: number;
  socPctScale: number;
  temperatureCScale: number;
}

export function modbusConfigFromEnv(): ModbusAdapterConfig {
  return {
    enabled: boolEnv('MODBUS_ENABLED', false),
    host: process.env.MODBUS_HOST ?? '127.0.0.1',
    port: numberEnv('MODBUS_PORT', 502),
    unitId: numberEnv('MODBUS_UNIT_ID', 1),
    nodeId: process.env.MODBUS_NODE_ID ?? 'modbus-01',
    siteId: process.env.MODBUS_SITE_ID ?? 'site-01',
    nodeType: (process.env.MODBUS_NODE_TYPE as ModbusNodeType | undefined) ?? 'OTHER',
    pollIntervalMs: numberEnv('MODBUS_POLL_INTERVAL_MS', 1000),
    registerStart: numberEnv('MODBUS_REGISTER_START', 0),
    registerCount: numberEnv('MODBUS_REGISTER_COUNT', 8),
    registerType: process.env.MODBUS_REGISTER_TYPE === 'input' ? 'input' : 'holding',
    pWRegister: optionalNumberEnv('MODBUS_P_W_REGISTER'),
    voltageVRegister: optionalNumberEnv('MODBUS_VOLTAGE_V_REGISTER'),
    currentARegister: optionalNumberEnv('MODBUS_CURRENT_A_REGISTER'),
    frequencyHzRegister: optionalNumberEnv('MODBUS_FREQUENCY_HZ_REGISTER'),
    socPctRegister: optionalNumberEnv('MODBUS_SOC_PCT_REGISTER'),
    temperatureCRegister: optionalNumberEnv('MODBUS_TEMPERATURE_C_REGISTER'),
    pWScale: numberEnv('MODBUS_P_W_SCALE', 1),
    voltageVScale: numberEnv('MODBUS_VOLTAGE_V_SCALE', 1),
    currentAScale: numberEnv('MODBUS_CURRENT_A_SCALE', 1),
    frequencyHzScale: numberEnv('MODBUS_FREQUENCY_HZ_SCALE', 1),
    socPctScale: numberEnv('MODBUS_SOC_PCT_SCALE', 1),
    temperatureCScale: numberEnv('MODBUS_TEMPERATURE_C_SCALE', 1),
  };
}

export async function startModbusAdapter(
  config: ModbusAdapterConfig,
  onTelemetry: (telemetry: Telemetry) => Promise<void>,
): Promise<() => Promise<void>> {
  if (!config.enabled) {
    return async () => undefined;
  }

  const client = new ModbusRTU();
  await client.connectTCP(config.host, { port: config.port });
  client.setID(config.unitId);
  client.setTimeout(3000);

  let running = true;
  let polling = false;

  const poll = async () => {
    if (!running || polling) return;
    polling = true;

    try {
      const registers = config.registerType === 'input'
        ? await client.readInputRegisters(config.registerStart, config.registerCount)
        : await client.readHoldingRegisters(config.registerStart, config.registerCount);

      const telemetry = mapModbusRegistersToTelemetry(registers.data, config);
      await onTelemetry(telemetry);
    } catch (error) {
      console.warn('Modbus polling error', error);
    } finally {
      polling = false;
    }
  };

  const timer = setInterval(() => {
    void poll();
  }, config.pollIntervalMs);

  await poll();

  return async () => {
    running = false;
    clearInterval(timer);
    await client.close(() => undefined);
  };
}

export function mapModbusRegistersToTelemetry(registers: number[], config: ModbusAdapterConfig): Telemetry {
  const read = (register: number | undefined, scale: number): number | null => {
    if (register == null) return null;
    const value = registers[register - config.registerStart];
    if (value == null || !Number.isFinite(value)) return null;
    return value * scale;
  };

  const start = config.registerStart;
  const pW = read(config.pWRegister ?? start + 0, config.pWScale) ?? 0;
  const voltageV = read(config.voltageVRegister ?? start + 1, config.voltageVScale);
  const currentA = read(config.currentARegister ?? start + 2, config.currentAScale);
  const frequencyHz = read(config.frequencyHzRegister ?? start + 3, config.frequencyHzScale);
  const socPct = read(config.socPctRegister ?? start + 4, config.socPctScale);
  const temperatureC = read(config.temperatureCRegister ?? start + 5, config.temperatureCScale);

  return {
    schemaVersion: 1,
    messageId: `modbus-${config.nodeId}-${randomUUID()}`,
    siteId: config.siteId,
    nodeId: config.nodeId,
    nodeType: config.nodeType,
    measuredAt: new Date().toISOString(),
    pW,
    voltageV,
    currentA,
    frequencyHz,
    socPct: socPct == null ? null : clamp(socPct, 0, 100),
    quality: 'valid',
    temperatureC,
  };
}

function boolEnv(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value == null) return fallback;
  return value.toLowerCase() === 'true';
}

function numberEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function optionalNumberEnv(name: string): number | undefined {
  if (process.env[name] == null || process.env[name] === '') return undefined;
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
