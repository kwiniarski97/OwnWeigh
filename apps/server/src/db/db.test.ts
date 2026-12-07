import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppDb, closeDatabase, openDatabase } from './database';
import { nextRev } from './rev';

describe('database', () => {
  let dir: string;
  let db: AppDb;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ow-db-'));
    db = openDatabase(dir);
  });
  afterEach(async () => {
    closeDatabase(db);
    await rm(dir, { recursive: true, force: true });
  });

  it('creates all tables', () => {
    const rows = db.$client.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
    const names = rows.map((r) => r.name);
    for (const t of ['users', 'records', 'shares', 'share_categories', 'meta']) expect(names).toContain(t);
  });

  it('creates an instance id on open and never overwrites it', () => {
    const read = () => db.$client.prepare("SELECT value FROM meta WHERE key = 'instance_id'").pluck().get() as string;
    const id = read();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    closeDatabase(db);
    db = openDatabase(dir);
    expect(read()).toBe(id);
  });

  it('sets pragmas', () => {
    expect(db.$client.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.$client.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('nextRev increments and works in a transaction', () => {
    expect(nextRev(db)).toBe(1);
    expect(nextRev(db)).toBe(2);
    expect(db.transaction((tx) => nextRev(tx))).toBe(3);
  });

  it('rev continues after reopen', () => {
    nextRev(db);
    nextRev(db);
    closeDatabase(db);
    db = openDatabase(dir);
    expect(nextRev(db)).toBe(3);
  });

  it('rolls back rev with a failed transaction', () => {
    expect(() =>
      db.transaction((tx) => {
        nextRev(tx);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(nextRev(db)).toBe(1);
  });
});
