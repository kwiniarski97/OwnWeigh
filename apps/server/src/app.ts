import type { LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { raw } from 'express';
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

/** Maps the TRUST_PROXY string onto what Express expects (boolean, hop count, or preset/CIDR list). */
export function parseTrustProxy(value: string): boolean | number | string {
  const v = value.trim();
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

export async function createApp(
  env: Env,
  overrides: AuthOverrides = {},
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env, overrides), {
    logger: LEVELS[env.LOG_LEVEL],
    bodyParser: false,
  });
  if (env.TRUST_PROXY !== undefined) app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));
  // Photo bytes: raw parser on this path only, mounted before JSON so the JSON limit elsewhere is unchanged.
  app.use('/api/photos', raw({ type: () => true, limit: env.PHOTO_MAX_BYTES }));
  app.useBodyParser('json', { limit: env.BODY_LIMIT });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ErrorFilter());
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('OwnWeigh').addServer(env.PUBLIC_URL).addBearerAuth().build(),
  );
  SwaggerModule.setup('api/docs', app, doc);
  return app;
}
