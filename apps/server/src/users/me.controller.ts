import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { MeResponse } from '@wr/shared';
import { CurrentUser } from '../auth/current-user';
import type { User } from './users.service';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: User): MeResponse {
    return { id: user.id, email: user.email, displayName: user.displayName };
  }
}
