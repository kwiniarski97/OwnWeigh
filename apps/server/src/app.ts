import type { LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AuthOverrides } from './auth/auth.module';
import { AppModule } from './app.module';
import { ErrorFilter } from './common/errors';
import type { Env } from './config/env';

const LEVELS: Record<Env['LOG_LEVEL'], LogLevel[]> = {
  error: ['error'],
  warn: ['error', 'warn'],
  log: ['error', 'warn', 'log'],
  debug: ['error', 'warn', 'log', 'debug'],
};

export async function createApp(env: Env, overrides: AuthOverrides = {}): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env, overrides), {
    logger: LEVELS[env.LOG_LEVEL],
    bodyParser: false,
  });
  app.useBodyParser('json', { limit: env.BODY_LIMIT });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ErrorFilter());
  const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Weight Record').addBearerAuth().build());
  SwaggerModule.setup('api/docs', app, doc);
  return app;
}
