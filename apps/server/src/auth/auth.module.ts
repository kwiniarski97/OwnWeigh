import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { JWTVerifyGetKey } from 'jose';
import type { Env } from '../config/env';
import { ENV } from '../config/env.token';
import { UsersService } from '../users/users.service';
import { AuthGuard } from './auth.guard';
import { OidcDiscovery } from './discovery';
import { JWKS, TokenVerifier } from './token-verifier';
import { createUserinfoFetcher, USERINFO, type UserinfoFetcher } from './userinfo';

export type AuthOverrides = { jwks?: JWTVerifyGetKey; userinfo?: UserinfoFetcher };

@Global()
@Module({})
export class AuthModule {
  /** `overrides` is for tests: they replace the network-backed providers. */
  static register(env: Env, overrides: AuthOverrides = {}): DynamicModule {
    return {
      module: AuthModule,
      providers: [
        { provide: ENV, useValue: env },
        OidcDiscovery,
        { provide: JWKS, useFactory: (d: OidcDiscovery) => overrides.jwks ?? d.getKey, inject: [OidcDiscovery] },
        { provide: USERINFO, useFactory: (d: OidcDiscovery) => overrides.userinfo ?? createUserinfoFetcher(d), inject: [OidcDiscovery] },
        TokenVerifier,
        UsersService,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [ENV, UsersService],
    };
  }
}
