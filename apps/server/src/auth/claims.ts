/** Non-empty string or undefined. */
export const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** The email claim, ignored when the provider says it is unverified (`email_verified: false`). */
export const verifiedEmail = (claims: Record<string, unknown>): string | undefined =>
  claims.email_verified === false ? undefined : str(claims.email);
