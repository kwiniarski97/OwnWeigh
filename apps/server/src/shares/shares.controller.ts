import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createShareSchema, type ShareDto, updateShareSchema, uuid } from '@ow/shared';
import { CurrentUser } from '../auth/current-user';
import { AppException } from '../common/errors';
import type { User } from '../users/users.service';
import { SharesService } from './shares.service';

/** A malformed id answers 404 like an unknown one, so ids can't be probed. */
function shareId(raw: string): string {
  const r = uuid.safeParse(raw);
  if (!r.success) throw new AppException('SHARE_NOT_FOUND', 404);
  return r.data;
}

@ApiTags('shares')
@ApiBearerAuth()
@Controller('shares')
export class SharesController {
  constructor(private readonly shares: SharesService) {}

  @Get()
  list(@CurrentUser() user: User): { outgoing: ShareDto[] } {
    return { outgoing: this.shares.listOutgoing(user.id) };
  }

  @Post()
  create(@CurrentUser() user: User, @Body() body: unknown): ShareDto {
    const { recipientId, categories } = createShareSchema.parse(body);
    return this.shares.create(user.id, recipientId, categories);
  }

  @Patch(':id')
  update(@CurrentUser() user: User, @Param('id') id: string, @Body() body: unknown): ShareDto {
    const sid = shareId(id);
    const { categories } = updateShareSchema.parse(body);
    return this.shares.update(user.id, sid, categories);
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(@CurrentUser() user: User, @Param('id') id: string): void {
    this.shares.revoke(user.id, shareId(id));
  }
}
