import { type DynamicModule, Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { Env } from '../config/env';
import { type AppDb, closeDatabase, openDatabase, resolveMigrationsDir } from './database';

export const DB = Symbol('DB');

@Global()
@Module({})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: AppDb) {}

  static register(env: Env): DynamicModule {
    return {
      module: DbModule,
      providers: [
        {
          provide: DB,
          useFactory: (): AppDb => {
            const migrationsFolder = resolveMigrationsDir();
            new Logger('Database').log(`Migrations folder: ${migrationsFolder}`);
            return openDatabase(env.DATA_DIR, migrationsFolder);
          },
        },
      ],
      exports: [DB],
    };
  }

  onApplicationShutdown(): void {
    closeDatabase(this.db);
  }
}
