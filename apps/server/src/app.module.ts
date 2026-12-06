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
import type { Env } from './config/env';
import { ENV } from './config/env.token';
import { PUBLIC_THROTTLER, PublicController } from './public/public.controller';

@Module({})
export class AppModule {
  static register(env: Env, overrides: AuthOverrides = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [DbModule.register(env), AuthModule.register(env, overrides), ThrottlerModule.forRoot({ throttlers: [{ name: PUBLIC_THROTTLER, ttl: 60_000, limit: 60 }] })],
      controllers: [PublicController, MeController, LookupController, SharesController, SyncController],
      providers: [PushService, PullService, SharesService, { provide: ENV, useValue: env }],
      exports: [ENV, SharesService],
    };
  }
}
