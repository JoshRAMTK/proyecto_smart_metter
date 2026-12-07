import { describe, expect, it } from 'vitest';
import { computeBalance, decideControl } from './control.js';
import type { Telemetry } from './telemetry.js';

const now = new Date('2026-11-30T14:00:00.000Z').getTime();

function node(partial: Partial<Telemetry> & Pick<Telemetry, 'nodeId' | 'nodeType' | 'pW'>): Telemetry {
  return {
    schemaVersion: 1,
    messageId: `${partial.nodeId}-1`,
    siteId: 'site-01',
    measuredAt: '2026-11-30T14:00:00.000Z',
    quality: 'valid',
    ...partial,
  };
}

describe('computeBalance', () => {
  it('calcula balance excluyendo la red principal', () => {
    const balance = computeBalance(
      'site-01',
      [
        node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000 }),
        node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000 }),
        node({ nodeId: 'bess-01', nodeType: 'BESS', pW: 0, socPct: 50 }),
        node({ nodeId: 'grid-01', nodeType: 'GRID', pW: -40_000 }),
      ],
      now,
    );

    expect(balance.pvW).toBe(100_000);
    expect(balance.loadConsumptionW).toBe(60_000);
    expect(balance.pBalanceW).toBe(40_000);
    expect(balance.gridW).toBe(-40_000);
  });

  it('marca nodos inválidos y stale', () => {
    const balance = computeBalance(
      'site-01',
      [
        node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000, quality: 'invalid' }),
        node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000, measuredAt: '2026-11-30T13:59:00.000Z' }),
      ],
      now,
    );

    expect(balance.invalidNodes).toContain('pv-01');
    expect(balance.staleNodes).toContain('load-01');
  });
});

describe('decideControl', () => {
  it('entra en safe_mode si datos son inseguros', () => {
    const nodes = [node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000, quality: 'invalid' })];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes);

    expect(control.safe).toBe(false);
    expect(control.decision).toBe('safe_mode');
    expect(control.command.type).toBe('ENTER_SAFE_MODE');
  });

  it('sugiere cargar BESS con excedente y SoC seguro', () => {
    const nodes = [
      node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000 }),
      node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000 }),
      node({ nodeId: 'bess-01', nodeType: 'BESS', pW: 0, socPct: 50 }),
    ];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes);

    expect(control.decision).toBe('absorb_surplus');
    expect(control.command.type).toBe('CHARGE_BESS');
    expect(control.command.targetPowerW).toBe(40_000);
  });

  it('detecta pico de voltaje y entra en safe_mode', () => {
    const nodes = [
      node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000, voltageV: 999 }),
      node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000, voltageV: 400 }),
      node({ nodeId: 'bess-01', nodeType: 'BESS', pW: 0, socPct: 50, voltageV: 400 }),
    ];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes);

    expect(balance.voltageSpikes).toHaveLength(1);
    expect(balance.voltageSpikes[0]?.nodeId).toBe('pv-01');
    expect(balance.voltageSpikes[0]?.voltageV).toBe(999);
    expect(control.safe).toBe(false);
    expect(control.decision).toBe('safe_mode');
    expect(control.command.type).toBe('ENTER_SAFE_MODE');
  });

  it('detecta frecuencia fuera de rango y entra en safe_mode', () => {
    const nodes = [
      node({ nodeId: 'grid-01', nodeType: 'GRID', pW: 0, frequencyHz: 48.0, voltageV: 400 }),
      node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000, frequencyHz: 50, voltageV: 400 }),
    ];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes);

    expect(balance.frequencySpikes).toHaveLength(1);
    expect(control.safe).toBe(false);
    expect(control.command.type).toBe('ENTER_SAFE_MODE');
  });

  it('detecta potencia por encima de límite', () => {
    const nodes = [
      node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000, voltageV: 400, maxPowerW: 50_000 }),
    ];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes);

    expect(balance.powerLimitViolations).toHaveLength(1);
    expect(control.safe).toBe(false);
  });

  it('marca aprobación requerida en modo manual', () => {
    const nodes = [
      node({ nodeId: 'pv-01', nodeType: 'PV', pW: 100_000, voltageV: 400 }),
      node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000, voltageV: 400 }),
      node({ nodeId: 'bess-01', nodeType: 'BESS', pW: 0, socPct: 50, voltageV: 400 }),
    ];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes, {}, now, 'manual');

    expect(control.mode).toBe('manual');
    expect(control.requiresApproval).toBe(true);
  });

  it('sugiere descargar BESS con déficit y SoC seguro', () => {
    const nodes = [
      node({ nodeId: 'pv-01', nodeType: 'PV', pW: 10_000 }),
      node({ nodeId: 'load-01', nodeType: 'LOAD', pW: -60_000 }),
      node({ nodeId: 'bess-01', nodeType: 'BESS', pW: 0, socPct: 50 }),
    ];
    const balance = computeBalance('site-01', nodes, now);
    const control = decideControl(balance, nodes);

    expect(control.decision).toBe('cover_deficit');
    expect(control.command.type).toBe('DISCHARGE_BESS');
    expect(control.command.targetPowerW).toBe(50_000);
  });
});
