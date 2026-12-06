import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { META_INSTANCE_ID_KEY } from '@wr/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase } from '../src/db/database';

const script = join(__dirname, '../scripts/backup.cjs');
const run = (...args: string[]) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const idOf = (file: string): string => {
  const db = new Database(file, { readonly: true });
  try {
    return db.prepare("SELECT value FROM meta WHERE key = 'instance_id'").pluck().get() as string;
  } finally {
    db.close();
  }
};
const countOf = (file: string): number => {
  const db = new Database(file, { readonly: true });
  try {
    return db.prepare('SELECT count(*) FROM users').pluck().get() as number;
  } finally {
    db.close();
  }
};

const keyOf = (file: string): string => {
  const db = new Database(file, { readonly: true });
  try {
    return db.prepare('SELECT key FROM meta WHERE value = ?').pluck().get(idOf(file)) as string;
  } finally {
    db.close();
  }
};

describe('backup.cjs', () => {
  let dir: string;
  let src: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'wr-backup-'));
    const db = openDatabase(dir);
    db.$client.prepare("INSERT INTO users (id, oidc_issuer, oidc_subject, display_name, created_at) VALUES ('u1', 'i', 's1', 'A', 1)").run();
    closeDatabase(db);
    src = join(dir, 'weight-record.db');
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('copies the data and gives the copy a fresh instance id, leaving the source untouched', () => {
    const before = idOf(src);
    const dest = join(dir, 'backup.db');
    expect(run(src, dest).trim()).toBe('ok');
    expect(existsSync(dest)).toBe(true);
    expect(countOf(dest)).toBe(1);
    expect(idOf(dest)).toMatch(/^[0-9a-f-]{36}$/);
    expect(idOf(dest)).not.toBe(before);
    expect(idOf(src)).toBe(before);
    expect(keyOf(dest)).toBe(META_INSTANCE_ID_KEY);
  });

  it('removes the copy when rotating its instance id fails', () => {
    const db = new Database(src);
    db.exec("CREATE TRIGGER block_meta BEFORE UPDATE ON meta BEGIN SELECT RAISE(ABORT, 'blocked'); END");
    db.close();
    const dest = join(dir, 'backup.db');
    const r = spawnSync(process.execPath, [script, src, dest], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(existsSync(dest)).toBe(false);
  });

  it('--rotate-only changes the instance id in place', () => {
    const before = idOf(src);
    expect(run('--rotate-only', src).trim()).toBe('ok');
    expect(idOf(src)).not.toBe(before);
    expect(countOf(src)).toBe(1);
  });

  it('uses DATA_DIR defaults', () => {
    const out = execFileSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, DATA_DIR: dir } });
    expect(out.trim()).toBe('ok');
    expect(existsSync(join(dir, 'backup.db'))).toBe(true);
  });

  it('exits 1 with a short message when the source is missing', () => {
    const r = spawnSync(process.execPath, [script, join(dir, 'nope.db'), join(dir, 'x.db')], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    expect(existsSync(join(dir, 'x.db'))).toBe(false);
  });
});
