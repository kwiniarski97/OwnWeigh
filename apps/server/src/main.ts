import 'reflect-metadata';
import { parseEnv } from './config/env';
import { createApp } from './app';

async function bootstrap(): Promise<void> {
  const env = parseEnv(process.env);
  const app = await createApp(env);
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}

bootstrap().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Startup failed');
  process.exit(1);
});
