/** Throttler names and limits, shared by the module setup and the controllers that use them. */
export const PUBLIC_THROTTLER = 'public';
export const LOOKUP_THROTTLER = 'lookup';
export const PUBLIC_LIMIT = { limit: 60, ttl: 60_000 };
export const LOOKUP_LIMIT = { limit: 10, ttl: 60_000 };
