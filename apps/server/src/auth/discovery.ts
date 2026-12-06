import { Injectable, Logger } from '@nestjs/common';
import { createRemoteJWKSet, type JWTVerifyGetKey } from 'jose';
import { Inject } from '@nestjs/common';
import type { Env } from '../config/env';
import { ENV } from '../config/env.token';

export type DiscoveryDoc = { issuer: string; jwks_uri: string; userinfo_endpoint?: string };

const TIMEOUT_MS = 5000;

/**
 * OIDC discovery, fetched lazily on first use and cached on success. A failure is
 * not cached: the next request retries (the issuer may still be booting).
 */
@Injectable()
export class OidcDiscovery {
  private readonly logger = new Logger('OidcDiscovery');
  private doc?: Promise<{ doc: DiscoveryDoc; jwks: JWTVerifyGetKey }>;

  constructor(@Inject(ENV) private readonly env: Env) {}

  private load(): Promise<{ doc: DiscoveryDoc; jwks: JWTVerifyGetKey }> {
    this.doc ??= this.fetchDoc().catch((e: unknown) => {
      this.doc = undefined;
      this.logger.warn(`discovery failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      throw e;
    });
    return this.doc;
  }

  private async fetchDoc(): Promise<{ doc: DiscoveryDoc; jwks: JWTVerifyGetKey }> {
    const url = `${this.env.OIDC_ISSUER.replace(/\/+$/, '')}/.well-known/openid-configuration`;
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`discovery answered HTTP ${res.status}`);
    const doc = (await res.json()) as Partial<DiscoveryDoc>;
    if (doc.issuer !== this.env.OIDC_ISSUER) throw new Error('discovery issuer mismatch');
    if (typeof doc.jwks_uri !== 'string') throw new Error('discovery has no jwks_uri');
    return { doc: doc as DiscoveryDoc, jwks: createRemoteJWKSet(new URL(doc.jwks_uri)) };
  }

  /** Key resolver for jose; discovery errors propagate to the verifier (-> 401). */
  readonly getKey: JWTVerifyGetKey = async (header, input) => {
    // Unknown-kid / verification failures are expected for hostile tokens: not logged here.
    return (await this.load()).jwks(header, input);
  };

  async userinfoEndpoint(): Promise<string | undefined> {
    return (await this.load()).doc.userinfo_endpoint;
  }
}
