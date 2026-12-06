import { Controller, Get, Inject, Injectable, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { type LookupResponse } from '@wr/shared';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user';
import { AppException } from '../common/errors';
import type { AppDb } from '../db/database';
import { DB } from '../db/db.module';
import { users } from '../db/schema';
import { PUBLIC_THROTTLER } from '../public/public.controller';
import type { User } from './users.service';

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
export class LookupController {
  constructor(@Inject(DB) private readonly db: AppDb) {}

  @Get('lookup')
  @Throttle({ [PUBLIC_THROTTLER]: { limit: 10, ttl: 60_000 } })
  lookup(@CurrentUser() me: User, @Query() query: unknown): LookupResponse {
    const { email } = lookupQuery.parse(query);
    if (me.email && me.email.toLowerCase() === email.toLowerCase()) {
      throw new AppException('CANNOT_SHARE_WITH_SELF', 400);
    }
    const matches = this.db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`)
      .limit(2)
      .all();
    // More than one match (not expected with a single issuer) is treated as not found rather than guessing.
    if (matches.length !== 1) throw new AppException('USER_NOT_FOUND', 404);
    return matches[0] as LookupResponse;
  }
}
