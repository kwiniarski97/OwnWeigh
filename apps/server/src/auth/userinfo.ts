import { Logger } from '@nestjs/common';
import type { OidcDiscovery } from './discovery';

export type UserinfoResult = { email?: string; name?: string; preferredUsername?: string };
export type UserinfoFetcher = (accessToken: string, expectedSub: string) => Promise<UserinfoResult | null>;
export const USERINFO = Symbol('USERINFO');

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** Default fetcher: the discovery `userinfo_endpoint`. Never throws. */
export function createUserinfoFetcher(discovery: OidcDiscovery): UserinfoFetcher {
  const logger = new Logger('Userinfo');
  return async (accessToken, expectedSub) => {
    try {
      const endpoint = await discovery.userinfoEndpoint();
      if (!endpoint) return null;
      const res = await fetch(endpoint, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) {
        logger.warn(`userinfo answered HTTP ${res.status}`);
        return null;
      }
      const j = (await res.json()) as Record<string, unknown>;
      // OIDC Core 5.3.2: the response must be for the same subject as the token.
      if (j.sub !== expectedSub) {
        logger.warn('userinfo sub mismatch, ignoring response');
        return null;
      }
      return { email: str(j.email), name: str(j.name), preferredUsername: str(j.preferred_username) };
    } catch (e) {
      logger.warn(`userinfo failed: ${e instanceof Error ? e.name : 'error'}`);
      return null;
    }
  };
}
