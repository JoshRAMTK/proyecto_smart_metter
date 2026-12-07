import { describe, expect, it } from 'vitest';
import { mapModbusRegistersToTelemetry, type ModbusAdapterConfig } from './modbus.js';

const config: ModbusAdapterConfig = {
  enabled: true,
  host: '127.0.0.1',
  port: 502,
  unitId: 1,
  nodeId: 'modbus-01',
  siteId: 'site-01',
  nodeType: 'OTHER',
  pollIntervalMs: 1000,
  registerStart: 0,
  registerCount: 8,
  registerType: 'holding',
  pWRegister: 0,
  voltageVRegister: 1,
  currentARegister: 2,
  frequencyHzRegister: 3,
  socPctRegister: 4,
  temperatureCRegister: 5,
  pWScale: 10,
  voltageVScale: 1,
  currentAScale: 0.1,
  frequencyHzScale: 0.01,
  socPctScale: 1,
  temperatureCScale: 0.1,
};

describe('mapModbusRegistersToTelemetry', () => {
  it('mapea registros y escalas a telemetría schemaVersion=1', () => {
    const telemetry = mapModbusRegistersToTelemetry([100, 400, 250, 5000, 55, 250], config);

    expect(telemetry.schemaVersion).toBe(1);
    expect(telemetry.siteId).toBe('site-01');
    expect(telemetry.nodeId).toBe('modbus-01');
    expect(telemetry.pW).toBe(1000);
    expect(telemetry.voltageV).toBe(400);
    expect(telemetry.currentA).toBe(25);
    expect(telemetry.frequencyHz).toBe(50);
    expect(telemetry.socPct).toBe(55);
    expect(telemetry.temperatureC).toBe(25);
    expect(telemetry.quality).toBe('valid');
  });

  it('acota SoC a 0..100', () => {
    const high = mapModbusRegistersToTelemetry([0, 400, 0, 5000, 150, 0], config);
    const low = mapModbusRegistersToTelemetry([0, 400, 0, 5000, -5, 0], config);

    expect(high.socPct).toBe(100);
    expect(low.socPct).toBe(0);
  });
});
