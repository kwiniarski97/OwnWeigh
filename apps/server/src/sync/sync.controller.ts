import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type PushResponse, pushRequestSchema } from '@wr/shared';
import { CurrentUser } from '../auth/current-user';
import type { User } from '../users/users.service';
import { PushService } from './push.service';

@ApiTags('sync')
@ApiBearerAuth()
@Controller('sync')
export class SyncController {
  constructor(private readonly pushService: PushService) {}

  @Post('push')
  @HttpCode(200)
  push(@CurrentUser() user: User, @Body() body: unknown): PushResponse {
    const { records } = pushRequestSchema.parse(body);
    return this.pushService.push(user, records);
  }
}
