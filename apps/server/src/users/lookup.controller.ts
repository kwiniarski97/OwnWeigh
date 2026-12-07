import { Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { type LookupResponse } from '@ow/shared';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user';
import { AppException } from '../common/errors';
import { PUBLIC_THROTTLER } from '../common/throttle';
import { UsersService, type User } from './users.service';

const lookupQuery = z.object({ email: z.string().trim().min(1) });

/** Throttles per authenticated user (the global AuthGuard has already set `req.user`). */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    return Promise.resolve((req.user as User).id);
  }
}

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(UserThrottlerGuard)
// Only the lookup throttler (LOOKUP_LIMIT, set globally) applies here.
@SkipThrottle({ [PUBLIC_THROTTLER]: true })
export class LookupController {
  constructor(private readonly users: UsersService) {}

  @Get('lookup')
  lookup(@CurrentUser() me: User, @Query() query: unknown): LookupResponse {
    const { email } = lookupQuery.parse(query);
    if (me.email && me.email.toLowerCase() === email.toLowerCase()) {
      throw new AppException('CANNOT_SHARE_WITH_SELF', 400);
    }
    const matches = this.users.findByEmail(email, 2);
    // More than one match (not expected with a single issuer) is treated as not found rather than guessing.
    if (matches.length !== 1) throw new AppException('USER_NOT_FOUND', 404);
    return matches[0] as LookupResponse;
  }
}
