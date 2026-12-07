import { describe, expect, it } from 'vitest';
import { TelemetrySchema } from './telemetry.js';

const validTelemetry = {
  schemaVersion: 1,
  messageId: 'msg-001',
  siteId: 'site-01',
  nodeId: 'pv-01',
  nodeType: 'PV',
  measuredAt: '2026-12-01T08:00:00.000Z',
  pW: 120000,
  voltageV: 400,
  currentA: 300,
  frequencyHz: 50,
  quality: 'valid',
};

describe('TelemetrySchema', () => {
  it('acepta telemetría válida', () => {
    const result = TelemetrySchema.safeParse(validTelemetry);

    expect(result.success).toBe(true);
  });

  it('aplica quality=valid por defecto', () => {
    const { quality: _quality, ...withoutQuality } = validTelemetry;
    const result = TelemetrySchema.safeParse(withoutQuality);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.quality).toBe('valid');
    }
  });

  it('rechaza schemaVersion distinto de 1', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, schemaVersion: 2 }).success).toBe(false);
  });

  it('rechaza messageId vacío', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, messageId: '' }).success).toBe(false);
  });

  it('rechaza nodeType desconocido', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, nodeType: 'DIESEL' }).success).toBe(false);
  });

  it('rechaza measuredAt inválido', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, measuredAt: 'not-a-date' }).success).toBe(false);
  });

  it('rechaza pW no finito', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, pW: Number.NaN }).success).toBe(false);
  });

  it('rechaza socPct fuera de 0..100', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, nodeType: 'BESS', socPct: 101 }).success).toBe(false);
  });

  it('rechaza quality desconocido', () => {
    expect(TelemetrySchema.safeParse({ ...validTelemetry, quality: 'weird' }).success).toBe(false);
  });
});
