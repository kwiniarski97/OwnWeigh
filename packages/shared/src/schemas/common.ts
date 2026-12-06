import { z } from 'zod';

export const uuid = z.uuid().refine((s) => s === s.toLowerCase(), 'uuid must be lowercase');
export const epochMs = z.int().min(0);

/** Calendar date YYYY-MM-DD; impossible dates (2026-02-30) are rejected. */
export const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    const t = new Date(Date.UTC(y, m - 1, d));
    // setUTCFullYear semantics: years 0-99 must not map to 1900-1999
    t.setUTCFullYear(y);
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }, 'invalid calendar date');

export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const scheduleSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('weekly'),
    weekday: z.int().min(1).max(7),
    time: hhmm,
  }),
  z.object({
    type: z.literal('every_n_days'),
    n: z.int().min(1).max(365),
    anchorDate: localDate,
    time: hhmm,
  }),
]);
export type Schedule = z.infer<typeof scheduleSchema>;

export const baseFields = {
  id: uuid,
  ownerId: uuid,
  createdAt: epochMs,
  updatedAt: epochMs,
};
