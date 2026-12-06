import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createApp } from '../../src/app';
import type { JWTVerifyGetKey } from 'jose';
import type { UserinfoFetcher } from '../../src/auth/userinfo';
import { parseEnv } from '../../src/config/env';
import { makeIssuer, TEST_CLIENT_ID, TEST_ISSUER } from './oidc';

export type TestApp = {
  app: NestExpressApplication;
  http: ReturnType<typeof request.agent>;
  dataDir: string;
  close(): Promise<void>;
};

export type TestAppOptions = { jwks?: JWTVerifyGetKey; userinfo?: UserinfoFetcher; env?: Record<string, string>; dataDir?: string };

export async function createTestApp(opts: TestAppOptions = {}): Promise<TestApp> {
  const dataDir = opts.dataDir ?? (await mkdtemp(join(tmpdir(), 'wr-test-')));
  const env = parseEnv({
    OIDC_ISSUER: TEST_ISSUER,
    OIDC_CLIENT_ID: TEST_CLIENT_ID,
    PUBLIC_URL: 'http://localhost:3000',
    LOG_LEVEL: 'error',
    DATA_DIR: dataDir,
    ...opts.env,
  });
  const app = await createApp(env, { jwks: opts.jwks ?? (await makeIssuer()).jwks, userinfo: opts.userinfo ?? (() => Promise.resolve(null)) });
  await app.init();
  const http = request.agent(app.getHttpServer());
  return {
    app,
    http,
    dataDir,
    async close() {
      await app.close();
      if (!opts.dataDir) await rm(dataDir, { recursive: true, force: true });
    },
  };
}
