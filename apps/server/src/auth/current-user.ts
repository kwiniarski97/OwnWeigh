import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { User } from '../users/users.service';

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): User => {
  return (ctx.switchToHttp().getRequest<Request & { user: User }>()).user;
});
