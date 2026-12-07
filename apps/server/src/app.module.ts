import { type DynamicModule, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule, type AuthOverrides } from './auth/auth.module';
import { SharesController } from './shares/shares.controller';
import { SharesService } from './shares/shares.service';
import { LookupController } from './users/lookup.controller';
import { MeController } from './users/me.controller';
import { PullService } from './sync/pull.service';
import { PushService } from './sync/push.service';
import { SyncController } from './sync/sync.controller';
import { DbModule } from './db/db.module';
import { InstanceService } from './db/instance';
import type { Env } from './config/env';
import { PhotosController } from './photos/photos.controller';
import { PhotosService } from './photos/photos.service';
import { PublicController } from './public/public.controller';
import { LOOKUP_LIMIT, LOOKUP_THROTTLER, PUBLIC_LIMIT, PUBLIC_THROTTLER } from './common/throttle';

@Module({})
export class AppModule {
  static register(env: Env, overrides: AuthOverrides = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [DbModule.register(env), AuthModule.register(env, overrides), ThrottlerModule.forRoot({ throttlers: [{ name: PUBLIC_THROTTLER, ...PUBLIC_LIMIT }, { name: LOOKUP_THROTTLER, ...LOOKUP_LIMIT }] })],
      controllers: [PublicController, MeController, LookupController, SharesController, SyncController, PhotosController],
      providers: [PhotosService, PushService, PullService, SharesService, InstanceService],
      exports: [SharesService],
    };
  }
}
