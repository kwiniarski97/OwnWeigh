import { MEASUREMENT_KEYS, builtinMeasurementTypeId, profileFields } from '@ow/shared';
import { hasOwnProfile, insertOwn, updateOwn } from '../../db/repo';
import { measurementTypes, type AppDb } from '../../db/schema';
import { parseDecimal } from '../../i18n/format';

export type ProfileInput = {
  heightCm: number;
  startWeightKg: number;
  startDate: string;
  goalWeightKg: number;
};

export type ProfileForm = Record<keyof ProfileInput, string>;
export type ProfileErrors = Partial<Record<keyof ProfileInput, string>>;

/** Field-by-field parse with the shared zod fields (no direct zod dependency needed here). */
function parseFields(candidate: Record<string, unknown>) {
  const issues: (keyof ProfileInput)[] = [];
  const value: Record<string, unknown> = {};
  for (const key of Object.keys(profileFields) as (keyof ProfileInput)[]) {
    const r = profileFields[key].safeParse(candidate[key]);
    if (r.success) value[key] = r.data;
    else issues.push(key);
  }
  return { issues, value: value as ProfileInput };
}

/** Local calendar date as YYYY-MM-DD. */
export function todayLocalDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 08:00 local time on a YYYY-MM-DD date, in epoch ms. */
function startOfDayEight(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 8, 0, 0, 0).getTime();
}

/**
 * Creates or updates the user's profile. The first time it also creates the six built-in measurement
 * types and the start weight entry, all in one transaction so a failure leaves nothing half-made.
 */
export function saveProfile(db: AppDb, me: string, input: ProfileInput, now: number): void {
  const { issues, value: fields } = parseFields(input);
  if (issues.length > 0) throw new Error(`invalid profile fields: ${issues.join(', ')}`);
  db.transaction((tx) => {
    if (hasOwnProfile(tx, me)) {
      updateOwn(tx, 'profile', me, fields, now);
      return;
    }
    insertOwn(tx, 'profile', { ownerId: me, ...fields }, now);
    // A built-in type that synced in before the profile is left alone: no UNIQUE conflict, and a type the
    // user archived on another device stays archived.
    const present = new Set(
      tx
        .select({ id: measurementTypes.id })
        .from(measurementTypes)
        .all()
        .map((r) => r.id),
    );
    MEASUREMENT_KEYS.forEach((key, i) => {
      if (present.has(builtinMeasurementTypeId(me, key))) return;
      insertOwn(
        tx,
        'measurement_types',
        { ownerId: me, key, customName: null, sortOrder: i, archived: false },
        now,
      );
    });
    insertOwn(
      tx,
      'weight_entries',
      {
        ownerId: me,
        measuredAt: startOfDayEight(fields.startDate),
        weightKg: fields.startWeightKg,
        note: null,
      },
      now,
    );
  });
}

/** Parses the typed form (decimal comma allowed) and maps problems to i18n keys, per field. */
export function validateProfileForm(
  form: ProfileForm,
): { ok: true; value: ProfileInput } | { ok: false; errors: ProfileErrors } {
  const errors: ProfileErrors = {};
  const numeric = ['heightCm', 'startWeightKg', 'goalWeightKg'] as const;
  const candidate: Record<string, unknown> = { startDate: form.startDate.trim() };
  for (const key of numeric) {
    const n = parseDecimal(form[key]);
    if (n === null) errors[key] = 'onboarding.profile.errors.number';
    else candidate[key] = n;
  }
  const parsed = parseFields(candidate);
  for (const key of parsed.issues) {
    if (errors[key]) continue;
    errors[key] =
      key === 'startDate'
        ? 'onboarding.profile.errors.date'
        : `onboarding.profile.errors.${key}.range`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: parsed.value };
}
