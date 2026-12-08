import { describe, expect, it, vi } from 'vitest';
import { purgeDecryptedTemps } from '../src/lock/decrypted-temps';
import { EXPORT_PREFIX } from '../src/privacy/purge';

// the native wiring is not under test here; keep react-native out of the node run
vi.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));

const file = (name: string) => ({ name, delete: vi.fn() });

describe('purgeDecryptedTemps', () => {
  it('deletes export files and clears views', () => {
    const a = file(`${EXPORT_PREFIX}1.csv`);
    const b = file(`${EXPORT_PREFIX}2.json`);
    const clearViews = vi.fn();
    purgeDecryptedTemps({ clearViews, listCacheFiles: () => [a, b] });
    expect(clearViews).toHaveBeenCalledTimes(1);
    expect(a.delete).toHaveBeenCalledTimes(1);
    expect(b.delete).toHaveBeenCalledTimes(1);
  });

  it('a throwing clearViews still deletes the export files and rethrows', () => {
    const a = file(`${EXPORT_PREFIX}1.csv`);
    const boom = new Error('boom');
    expect(() =>
      purgeDecryptedTemps({
        clearViews: () => {
          throw boom;
        },
        listCacheFiles: () => [a],
      }),
    ).toThrow(boom);
    expect(a.delete).toHaveBeenCalledTimes(1);
  });

  it('leaves other cache files alone', () => {
    const other = file('something-else.txt');
    purgeDecryptedTemps({ clearViews: () => undefined, listCacheFiles: () => [other] });
    expect(other.delete).not.toHaveBeenCalled();
  });
});
