import { Controller, Delete, Get, HttpCode } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { MeResponse } from '@wr/shared';
import { CurrentUser } from '../auth/current-user';
import { UsersService, type User } from './users.service';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  me(@CurrentUser() user: User): MeResponse {
    return { id: user.id, email: user.email, displayName: user.displayName };
  }

  @Delete()
  @HttpCode(204)
  deleteAccount(@CurrentUser() user: User): void {
    this.users.deleteAccount(user.id);
  }
}
