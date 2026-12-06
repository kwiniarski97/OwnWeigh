import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createApp } from '../../src/app';
import { parseEnv } from '../../src/config/env';

export type TestApp = {
  app: NestExpressApplication;
  http: ReturnType<typeof request.agent>;
  dataDir: string;
  close(): Promise<void>;
};

export async function createTestApp(envOverrides: Record<string, string> = {}): Promise<TestApp> {
  const dataDir = await mkdtemp(join(tmpdir(), 'wr-test-'));
  const env = parseEnv({
    OIDC_ISSUER: 'http://localhost:8080/realms/weight-record',
    OIDC_CLIENT_ID: 'weight-record-app',
    PUBLIC_URL: 'http://localhost:3000',
    LOG_LEVEL: 'error',
    DATA_DIR: dataDir,
    ...envOverrides,
  });
  const app = await createApp(env);
  await app.init();
  const http = request.agent(app.getHttpServer());
  return {
    app,
    http,
    dataDir,
    async close() {
      await app.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}
