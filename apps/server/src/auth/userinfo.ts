import { Logger } from '@nestjs/common';
import type { OidcDiscovery } from './discovery';

export type UserinfoResult = { email?: string; name?: string; preferredUsername?: string };
export type UserinfoFetcher = (accessToken: string) => Promise<UserinfoResult | null>;
export const USERINFO = Symbol('USERINFO');

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** Default fetcher: the discovery `userinfo_endpoint`. Never throws. */
export function createUserinfoFetcher(discovery: OidcDiscovery): UserinfoFetcher {
  const logger = new Logger('Userinfo');
  return async (accessToken) => {
    try {
      const endpoint = await discovery.userinfoEndpoint();
      if (!endpoint) return null;
      const res = await fetch(endpoint, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) {
        logger.warn(`userinfo answered HTTP ${res.status}`);
        return null;
      }
      const j = (await res.json()) as Record<string, unknown>;
      return { email: str(j.email), name: str(j.name), preferredUsername: str(j.preferred_username) };
    } catch (e) {
      logger.warn(`userinfo failed: ${e instanceof Error ? e.name : 'error'}`);
      return null;
    }
  };
}
