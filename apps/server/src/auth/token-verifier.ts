import { Inject, Injectable } from '@nestjs/common';
import { type JWTPayload, type JWTVerifyGetKey, jwtVerify } from 'jose';
import { AppException } from '../common/errors';
import type { Env } from '../config/env';
import { ENV } from '../config/env.token';

export const JWKS = Symbol('JWKS');

export type VerifiedClaims = {
  iss: string;
  sub: string;
  email?: string;
  name?: string;
  preferredUsername?: string;
  groups?: string[];
};

const ALGORITHMS = ['RS256', 'PS256', 'ES256', 'EdDSA'];
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

@Injectable()
export class TokenVerifier {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(JWKS) private readonly jwks: JWTVerifyGetKey,
  ) {}

  async verify(token: string): Promise<VerifiedClaims> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.jwks, {
        issuer: this.env.OIDC_ISSUER,
        algorithms: ALGORITHMS,
        clockTolerance: 30,
      }));
    } catch {
      throw new AppException('UNAUTHENTICATED', 401);
    }
    if (!payload.sub || !this.audienceOk(payload)) throw new AppException('UNAUTHENTICATED', 401);

    const rawGroups = payload[this.env.OIDC_GROUPS_CLAIM];
    const groups = Array.isArray(rawGroups) ? rawGroups.filter((g): g is string => typeof g === 'string') : undefined;
    if (this.env.OIDC_REQUIRED_GROUP && !(Array.isArray(rawGroups) && rawGroups.includes(this.env.OIDC_REQUIRED_GROUP))) {
      throw new AppException('FORBIDDEN_GROUP', 403);
    }

    const claims: VerifiedClaims = { iss: this.env.OIDC_ISSUER, sub: payload.sub };
    const email = str(payload.email);
    const name = str(payload.name);
    const preferredUsername = str(payload.preferred_username);
    if (email) claims.email = email;
    if (name) claims.name = name;
    if (preferredUsername) claims.preferredUsername = preferredUsername;
    if (groups) claims.groups = groups;
    return claims;
  }

  private audienceOk(p: JWTPayload): boolean {
    const aud = typeof p.aud === 'string' ? [p.aud] : (p.aud ?? []);
    if (this.env.OIDC_AUDIENCE) return aud.includes(this.env.OIDC_AUDIENCE);
    return p.azp === this.env.OIDC_CLIENT_ID || aud.includes(this.env.OIDC_CLIENT_ID);
  }
}
