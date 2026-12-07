import { Controller, Get, HttpCode, Param, Put, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { uuid } from '@ow/shared';
import type { Request, Response } from 'express';
import { CurrentUser } from '../auth/current-user';
import { AppException } from '../common/errors';
import type { User } from '../users/users.service';
import { PhotosService } from './photos.service';

/** A malformed id answers 404 like an unknown one. */
function photoId(raw: string): string {
  const r = uuid.safeParse(raw);
  if (!r.success) throw new AppException('PHOTO_NOT_FOUND', 404);
  return r.data;
}

@ApiTags('photos')
@ApiBearerAuth()
@Controller('photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Put(':id')
  @HttpCode(204)
  async upload(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    const body: unknown = req.body;
    const bytes = Buffer.isBuffer(body) ? body : Buffer.alloc(0);
    await this.photos.upload(user, photoId(id), bytes, req.is('image/jpeg') === 'image/jpeg');
  }

  @Get(':id')
  async download(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const bytes = await this.photos.download(user, photoId(id));
    res
      .status(200)
      .set({ 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' })
      .send(bytes);
  }
}
