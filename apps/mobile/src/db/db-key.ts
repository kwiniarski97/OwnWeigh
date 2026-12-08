import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const INFO = utf8ToBytes('ownweigh-db-v1');

/** The SQLCipher key for every account database, derived from the device's data key (never the data key itself). */
export function deriveDbKey(dataKey: Uint8Array): Uint8Array {
  if (dataKey.length !== 32) throw new Error('data key must be 32 bytes');
  // A wiped key (filled with zeros on lock) must never seal a database: nothing could open it again.
  if (dataKey.every((b) => b === 0)) throw new Error('data key is wiped');
  return hkdf(sha256, dataKey, new Uint8Array(0), INFO, 32);
}

/** A raw SQLCipher key literal, `"x'<hex>'"`: skips SQLCipher's PBKDF2, the key is already random. */
export function keyPragmaValue(dbKey: Uint8Array): string {
  if (dbKey.length !== 32) throw new Error('db key must be 32 bytes');
  return `"x'${bytesToHex(dbKey)}'"`;
}
