import { z } from 'zod';
import { CATEGORIES } from '../constants';
import type { Category } from '../constants';
import { semver } from '../logic/version';
import { uuid } from '../schemas/common';
import type { SyncRecord } from '../schemas/sync-record';

export const ErrorCode = z.enum([
  'UNAUTHENTICATED',
  'FORBIDDEN_GROUP',
  'VALIDATION_FAILED',
  'NOT_OWNER',
  'USER_NOT_FOUND',
  'CANNOT_SHARE_WITH_SELF',
  'SHARE_NOT_FOUND',
  'SHARE_EXISTS',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'PHOTO_NOT_FOUND',
  'UNSUPPORTED_MEDIA',
  'INTERNAL',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const errorBodySchema = z.object({ code: ErrorCode });
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** `meta` key holding the server's random instance id (shared with the backup script). */
export const META_INSTANCE_ID_KEY = 'instance_id';

export const configResponseSchema = z.object({
  issuer: z.url(),
  clientId: z.string(),
  scopes: z.array(z.string()),
  serverVersion: semver,
  minAppVersion: semver,
  instanceId: uuid,
});
export type ConfigResponse = z.infer<typeof configResponseSchema>;

export const meResponseSchema = z.object({
  id: uuid,
  email: z.string().nullable(),
  displayName: z.string(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const PUSH_MAX_RECORDS = 500;
export const PULL_DEFAULT_LIMIT = 500;
export const PULL_MAX_LIMIT = 1000;

export const pushRequestSchema = z.object({
  // Records are validated one by one on the server (per-record results).
  records: z.array(z.looseObject({ id: z.string() })).max(PUSH_MAX_RECORDS),
});
export type PushRequest = z.infer<typeof pushRequestSchema>;

export type PushResult =
  | { id: string; status: 'accepted'; rev: number }
  | { id: string; status: 'ignored' }
  | { id: string; status: 'rejected'; code: ErrorCode };
export type PushResponse = { results: PushResult[] };

export const pullQuerySchema = z.object({
  since: z.string().default('0'),
  limit: z.coerce.number().int().min(1).max(PULL_MAX_LIMIT).default(PULL_DEFAULT_LIMIT),
});
export type PullQuery = z.infer<typeof pullQuerySchema>;

export type VisibilityEntry = { ownerId: string; displayName: string; categories: Category[] };
export type PullResponse = {
  records: SyncRecord[];
  visibility: VisibilityEntry[];
  cursor: string;
  hasMore: boolean;
  instanceId: string;
};

export const lookupResponseSchema = z.object({ id: uuid, displayName: z.string() });
export type LookupResponse = z.infer<typeof lookupResponseSchema>;

const categoryList = z
  .array(z.enum(CATEGORIES))
  .min(1)
  .refine((c) => new Set(c).size === c.length, 'duplicate categories');
export const createShareSchema = z.object({ recipientId: uuid, categories: categoryList });
export type CreateShare = z.infer<typeof createShareSchema>;
export const updateShareSchema = z.object({ categories: categoryList });
export type UpdateShare = z.infer<typeof updateShareSchema>;

export type ShareDto = {
  id: string;
  recipientId: string;
  recipientDisplayName: string;
  categories: Category[];
  createdAt: number;
  updatedAt: number;
};
