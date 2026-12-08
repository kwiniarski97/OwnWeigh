import { keyPragmaValue } from './db-key';

// SQL for converting a database between plain and SQLCipher with ATTACH … KEY + sqlcipher_export.
// Statements that carry a key must never reach a log or an error message (see cipher-native.ts).

/** Attaches `path` as `dst`, keyed, or plain with `KEY ''`. */
export function attachSql(path: string, key: Uint8Array | null): string {
  const quoted = `'${path.replace(/'/g, "''")}'`;
  return `ATTACH DATABASE ${quoted} AS dst KEY ${key ? keyPragmaValue(key) : "''"}`;
}

export const EXPORT_SQL = "SELECT sqlcipher_export('dst')";
export const DETACH_SQL = 'DETACH DATABASE dst';

/** sqlcipher_export does not copy user_version. */
export function copyUserVersionSql(v: number): string {
  if (!Number.isInteger(v) || v < 0) throw new Error('invalid user_version');
  return `PRAGMA dst.user_version = ${v}`;
}
