import { type DynamicModule, Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { Env } from '../config/env';
import { type AppDb, closeDatabase, openDatabase } from './database';

export const DB = Symbol('DB');

@Global()
@Module({})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: AppDb) {}

  static register(env: Env): DynamicModule {
    return {
      module: DbModule,
      providers: [{ provide: DB, useFactory: (): AppDb => openDatabase(env.DATA_DIR) }],
      exports: [DB],
    };
  }

  onApplicationShutdown(): void {
    closeDatabase(this.db);
  }
}
