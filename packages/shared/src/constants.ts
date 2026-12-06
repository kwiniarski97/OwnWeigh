export const CATEGORIES = ['weight', 'measurements', 'medication', 'notes'] as const;
export type Category = (typeof CATEGORIES)[number];

export const ENTITIES = [
  'profile',
  'weight_entries',
  'measurement_types',
  'measurement_entries',
  'medications',
  'dose_changes',
  'shots',
  'checkins',
  'side_effects',
  'reminder_rules',
] as const;
export type EntityName = (typeof ENTITIES)[number];

/** Category that shares the entity; null means never shared. */
export const CATEGORY_OF: Record<EntityName, Category | null> = {
  profile: 'weight',
  weight_entries: 'weight',
  measurement_types: 'measurements',
  measurement_entries: 'measurements',
  medications: 'medication',
  dose_changes: 'medication',
  shots: 'medication',
  checkins: 'notes',
  side_effects: 'notes',
  reminder_rules: null,
};

/** Injection sites, also the rotation order. */
export const SITES = [
  'abdomen_left',
  'abdomen_right',
  'thigh_left',
  'thigh_right',
  'arm_left',
  'arm_right',
] as const;
export type Site = (typeof SITES)[number];

export const MEASUREMENT_KEYS = ['waist', 'hips', 'chest', 'neck', 'upper_arm', 'thigh'] as const;
export type MeasurementKey = (typeof MEASUREMENT_KEYS)[number];

export const SIDE_EFFECT_TAGS = [
  'nausea',
  'vomiting',
  'constipation',
  'diarrhea',
  'heartburn',
  'fatigue',
  'headache',
  'dizziness',
  'low_appetite',
  'injection_site_reaction',
  'custom',
] as const;
export type SideEffectTag = (typeof SIDE_EFFECT_TAGS)[number];
