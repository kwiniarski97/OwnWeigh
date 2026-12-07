import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { ConfigResponse } from '@ow/shared';
import { Public } from '../auth/public';
import { LOOKUP_THROTTLER, PUBLIC_LIMIT, PUBLIC_THROTTLER } from '../common/throttle';
import pkg from '../../package.json';
import type { Env } from '../config/env';
import { ENV } from '../config/env.token';
import { InstanceService } from '../db/instance';

// Guard + limit are applied on this controller only, so they never leak onto
// future authenticated routes.
@ApiTags('public')
@Public()
@Controller()
@UseGuards(ThrottlerGuard)
@SkipThrottle({ [LOOKUP_THROTTLER]: true })
@Throttle({ [PUBLIC_THROTTLER]: PUBLIC_LIMIT })
export class PublicController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly instance: InstanceService,
  ) {}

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
      instanceId: this.instance.id,
    };
  }
}
