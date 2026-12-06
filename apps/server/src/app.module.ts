import { type DynamicModule, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { DbModule } from './db/db.module';
import type { Env } from './config/env';
import { ENV } from './config/env.token';
import { PUBLIC_THROTTLER, PublicController } from './public/public.controller';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [DbModule.register(env), ThrottlerModule.forRoot({ throttlers: [{ name: PUBLIC_THROTTLER, ttl: 60_000, limit: 60 }] })],
      controllers: [PublicController],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
