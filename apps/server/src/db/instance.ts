import { Inject, Injectable } from '@nestjs/common';
import type { AppDb } from './database';
import { DB } from './db.module';
import { ensureInstanceId } from './instance-id';

/** Random id of this database; phones reset their sync state when it changes (e.g. after a restore). */
@Injectable()
export class InstanceService {
  readonly id: string;
  constructor(@Inject(DB) db: AppDb) {
    this.id = ensureInstanceId(db);
  }
}
