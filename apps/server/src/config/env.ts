import { semver } from '@ow/shared';
import { z } from 'zod';

const envSchema = z.object({
  OIDC_ISSUER: z.url(),
  OIDC_CLIENT_ID: z.string().min(1),
  OIDC_AUDIENCE: z.string().min(1).optional(),
  OIDC_REQUIRED_GROUP: z.string().min(1).optional(),
  OIDC_GROUPS_CLAIM: z.string().min(1).default('groups'),
  PUBLIC_URL: z.url(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug']).default('log'),
  DATA_DIR: z.string().min(1).default('/data'),
  MIN_APP_VERSION: semver.default('0.1.0'),
  BODY_LIMIT: z.string().min(1).default('2mb'),
  /** Largest accepted photo upload, in bytes. */
  PHOTO_MAX_BYTES: z.coerce.number().int().min(1).default(10485760),
  /** Express `trust proxy` setting: `true`/`false`, a hop count, or a preset such as `loopback`. Unset = trust nothing. */
  TRUST_PROXY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Parses raw environment variables. Errors list key names only, never values. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  // Treat empty strings (e.g. `OIDC_AUDIENCE=` in compose files) as unset.
  const cleaned = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v !== undefined && v !== ''),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((i) => String(i.path[0] ?? '(env)')))];
    throw new Error(`Invalid environment configuration. Check these variables: ${keys.join(', ')}`);
  }
  return result.data;
}
