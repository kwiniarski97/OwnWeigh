import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { ConfigResponse } from '@wr/shared';
import { Public } from '../auth/public';
import pkg from '../../package.json';
import type { Env } from '../config/env';
import { ENV } from '../config/env.token';

export const PUBLIC_THROTTLER = 'public';

// Guard + limit are applied on this controller only, so they never leak onto
// future authenticated routes.
@ApiTags('public')
@Public()
@Controller()
@UseGuards(ThrottlerGuard)
@Throttle({ [PUBLIC_THROTTLER]: { limit: 60, ttl: 60_000 } })
export class PublicController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  @Get('health')
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('config')
  config(): ConfigResponse {
    const scopes = ['openid', 'profile', 'email', 'offline_access'];
    if (this.env.OIDC_REQUIRED_GROUP) scopes.push('groups');
    return {
      issuer: this.env.OIDC_ISSUER,
      clientId: this.env.OIDC_CLIENT_ID,
      scopes,
      serverVersion: pkg.version,
      minAppVersion: this.env.MIN_APP_VERSION,
    };
  }
}
