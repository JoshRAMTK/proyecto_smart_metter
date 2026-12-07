import { z } from 'zod';

export const NodeTypeSchema = z.enum(['PV', 'BESS', 'LOAD', 'GRID', 'OTHER']);
export const QualitySchema = z.enum(['valid', 'estimated', 'stale', 'invalid']);

export const TelemetrySchema = z.object({
  schemaVersion: z.literal(1),
  messageId: z.string().min(1).max(128),
  siteId: z.string().min(1).max(128),
  nodeId: z.string().min(1).max(128),
  nodeType: NodeTypeSchema,
  measuredAt: z
    .string()
    .min(1)
    .refine((value) => !Number.isNaN(Date.parse(value)), 'measuredAt debe ser una fecha ISO válida'),
  sequence: z.number().int().nonnegative().nullable().optional(),
  pW: z.number().finite(),
  voltageV: z.number().finite().nullable().optional(),
  currentA: z.number().finite().nullable().optional(),
  frequencyHz: z.number().finite().nullable().optional(),
  socPct: z.number().min(0).max(100).nullable().optional(),
  quality: QualitySchema.default('valid'),
  temperatureC: z.number().finite().nullable().optional(),
  maxPowerW: z.number().positive().finite().nullable().optional(),
  maxCurrentA: z.number().positive().finite().nullable().optional(),
  maxTempC: z.number().finite().nullable().optional(),
});

export type Telemetry = z.infer<typeof TelemetrySchema>;
export type NodeType = z.infer<typeof NodeTypeSchema>;
