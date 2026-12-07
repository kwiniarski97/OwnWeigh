import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type PullResponse, pullQuerySchema, type PushResponse, pushRequestSchema } from '@ow/shared';
import { CurrentUser } from '../auth/current-user';
import type { User } from '../users/users.service';
import { PullService } from './pull.service';
import { PushService } from './push.service';

@ApiTags('sync')
@ApiBearerAuth()
@Controller('sync')
export class SyncController {
  constructor(
    private readonly pushService: PushService,
    private readonly pullService: PullService,
  ) {}

  @Post('push')
  @HttpCode(200)
  push(@CurrentUser() user: User, @Body() body: unknown): Promise<PushResponse> {
    const { records } = pushRequestSchema.parse(body);
    return this.pushService.push(user, records);
  }

  @Get('pull')
  pull(@CurrentUser() user: User, @Query() query: unknown): PullResponse {
    const { since, limit } = pullQuerySchema.parse(query);
    return this.pullService.pull(user, since, limit);
  }
}
