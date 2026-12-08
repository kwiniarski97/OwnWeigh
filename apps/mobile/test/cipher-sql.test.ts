import { describe, expect, it } from 'vitest';
import { DETACH_SQL, EXPORT_SQL, attachSql, copyUserVersionSql } from '../src/db/cipher-sql';
import { keyPragmaValue } from '../src/db/db-key';

const KEY = new Uint8Array(32).fill(0xab);

describe('cipher sql', () => {
  it('attachSql quotes a path containing an apostrophe', () => {
    expect(attachSql("/data/o'brien/ow.sdb.tmp", null)).toBe(
      "ATTACH DATABASE '/data/o''brien/ow.sdb.tmp' AS dst KEY ''",
    );
  });

  it('attachSql with a key matches the pragma format', () => {
    expect(attachSql('/d/ow.sdb.tmp', KEY)).toBe(
      `ATTACH DATABASE '/d/ow.sdb.tmp' AS dst KEY ${keyPragmaValue(KEY)}`,
    );
  });

  it("attachSql with null uses KEY ''", () => {
    expect(attachSql('/d/ow.db.tmp', null)).toMatch(/ KEY ''$/);
  });

  it('copyUserVersionSql sets the attached database version and rejects non-integers', () => {
    expect(copyUserVersionSql(7)).toBe('PRAGMA dst.user_version = 7');
    expect(() => copyUserVersionSql(1.5)).toThrow();
    expect(() => copyUserVersionSql(-1)).toThrow();
    expect(() => copyUserVersionSql(Number.NaN)).toThrow();
  });

  it('export and detach target the attached database', () => {
    expect(EXPORT_SQL).toBe("SELECT sqlcipher_export('dst')");
    expect(DETACH_SQL).toBe('DETACH DATABASE dst');
  });
});
