import { describe, expect, it } from 'vitest';
import { createEncryptedPhotoFs } from '../src/features/photos/encrypted-photo-fs';
import { isSealed, nobleAes } from '../src/features/photos/photo-cipher';
import type { PhotoFolder } from '../src/features/photos/photo-files';
import { createPhotoMigrator } from '../src/features/photos/photo-migration';
import { makeMemoryPhotoFs, makeMemoryViewStore } from './helpers/photo-fs';

const KEY = new Uint8Array(32).fill(7);
const FOLDERS: PhotoFolder[] = ['own', 'shared', 'staging'];
const jpeg = (n: number) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, n, n + 1, n + 2]);
let counter = 0;
const rnd = (n: number) => new Uint8Array(n).map(() => ++counter % 256);

function setup() {
  const inner = makeMemoryPhotoFs();
  const views = makeMemoryViewStore();
  const migrator = createPhotoMigrator({ inner, aes: nobleAes, randomBytes: rnd, views });
  const wrapped = createEncryptedPhotoFs({
    inner,
    mode: () => ({ kind: 'key', key: KEY }),
    aes: nobleAes,
    randomBytes: rnd,
    views,
  });
  const originals = new Map<string, Uint8Array>();
  FOLDERS.forEach((folder, i) => {
    for (const id of ['a', 'b']) {
      const bytes = jpeg(i * 10 + id.charCodeAt(0));
      inner.files[folder].set(id, bytes);
      originals.set(`${folder}/${id}`, bytes);
    }
  });
  const snapshot = () =>
    new Map(
      FOLDERS.flatMap((f) => [...inner.files[f]].map(([id, b]) => [`${f}/${id}`, b] as const)),
    );
  return { inner, views, migrator, wrapped, originals, snapshot };
}

describe('photo migrator', () => {
  it('encryptAll seals every file in all three folders and leaves them readable through the wrapper', async () => {
    const { inner, views, migrator, wrapped, originals } = setup();
    views.write('own-a.jpg', jpeg(1));
    await migrator.encryptAll(KEY);
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(isSealed(inner.files[folder].get(id)!)).toBe(true);
        expect(wrapped.read(folder, id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
    expect(views.files.size).toBe(0);
  });

  it('decryptAll restores the original bytes', async () => {
    const { inner, views, migrator, originals } = setup();
    await migrator.encryptAll(KEY);
    views.write('own-a.jpg', jpeg(1));
    await migrator.decryptAll(KEY);
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(inner.files[folder].get(id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
    expect(views.files.size).toBe(0);
  });

  it('running encryptAll twice changes nothing the second time', async () => {
    const { migrator, snapshot } = setup();
    await migrator.encryptAll(KEY);
    const first = snapshot();
    await migrator.encryptAll(KEY);
    const second = snapshot();
    expect(second.size).toBe(first.size);
    for (const [k, v] of first) expect(second.get(k)).toBe(v); // same bytes object: not rewritten
  });

  it('running decryptAll twice changes nothing the second time', async () => {
    const { migrator, snapshot } = setup();
    await migrator.decryptAll(KEY); // all plaintext already
    const first = snapshot();
    await migrator.decryptAll(KEY);
    for (const [k, v] of first) expect(snapshot().get(k)).toBe(v);
  });

  it('a half-sealed folder (some files already sealed) ends fully sealed', async () => {
    const { inner, migrator, wrapped, originals } = setup();
    wrapped.write('own', 'a', originals.get('own/a')!);
    const sealedA = inner.files.own.get('a');
    expect(isSealed(sealedA!)).toBe(true);
    await migrator.encryptAll(KEY);
    expect(inner.files.own.get('a')).toBe(sealedA); // already sealed: left alone
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(isSealed(inner.files[folder].get(id)!)).toBe(true);
        expect(wrapped.read(folder, id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
  });

  it('a failing file does not stop the others and the error is rethrown', async () => {
    const { inner, views, migrator } = setup();
    const boom = new Error('disk full');
    const replace = inner.replace;
    inner.replace = (folder, id, bytes) => {
      if (folder === 'own' && id === 'a') throw boom;
      replace(folder, id, bytes);
    };
    views.write('own-b.jpg', jpeg(1));
    await expect(migrator.encryptAll(KEY)).rejects.toThrow(boom);
    expect(isSealed(inner.files.own.get('a')!)).toBe(false);
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        if (folder === 'own' && id === 'a') continue;
        expect(isSealed(inner.files[folder].get(id)!)).toBe(true);
      }
    }
    expect(views.files.size).toBe(0);
  });

  it('decryptAll with a file that cannot be opened leaves it sealed, converts the rest and rethrows', async () => {
    const { inner, migrator } = setup();
    await migrator.encryptAll(KEY);
    const bad = inner.files.shared.get('b')!.slice();
    bad[bad.length - 1] ^= 1;
    inner.files.shared.set('b', bad);
    await expect(migrator.decryptAll(KEY)).rejects.toThrow();
    expect(inner.files.shared.get('b')).toEqual(bad);
    expect(isSealed(inner.files.own.get('a')!)).toBe(false);
    expect(isSealed(inner.files.staging.get('b')!)).toBe(false);
  });

  it('the old bytes stay until the new ones are written', async () => {
    const { inner, migrator, wrapped, originals } = setup();
    let failOnce = true;
    const replace = inner.replace;
    inner.replace = (folder, id, bytes) => {
      if (failOnce && folder === 'staging' && id === 'b') {
        failOnce = false;
        throw new Error('write failed');
      }
      replace(folder, id, bytes);
    };
    await expect(migrator.encryptAll(KEY)).rejects.toThrow('write failed');
    expect(inner.files.staging.get('b')).toEqual(originals.get('staging/b'));
    expect(wrapped.read('staging', 'b')).toEqual(originals.get('staging/b'));
    await migrator.encryptAll(KEY);
    expect(isSealed(inner.files.staging.get('b')!)).toBe(true);
    expect(wrapped.read('staging', 'b')).toEqual(originals.get('staging/b'));
  });

  it('a cipher whose output does not open again never replaces the plaintext', async () => {
    const { inner, views, originals } = setup();
    const broken = {
      seal: nobleAes.seal,
      open: () => new Uint8Array([1, 2, 3]),
    };
    const migrator = createPhotoMigrator({ inner, aes: broken, randomBytes: rnd, views });
    await expect(migrator.encryptAll(KEY)).rejects.toThrow();
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(inner.files[folder].get(id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
  });

  it('a round trip that differs in one byte (same length) never replaces the plaintext', async () => {
    const { inner, views, originals } = setup();
    const flipLast = {
      seal: nobleAes.seal,
      open: (...args: Parameters<typeof nobleAes.open>) => {
        const out = nobleAes.open(...args);
        out[out.length - 1] ^= 1;
        return out;
      },
    };
    const migrator = createPhotoMigrator({ inner, aes: flipLast, randomBytes: rnd, views });
    await expect(migrator.encryptAll(KEY)).rejects.toThrow('round-trip');
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(inner.files[folder].get(id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
  });

  it('never writes through write, move or remove (only replace)', async () => {
    const { inner, migrator } = setup();
    const used: string[] = [];
    inner.write = () => void used.push('write');
    inner.move = () => void used.push('move');
    inner.remove = () => void used.push('remove');
    await migrator.encryptAll(KEY);
    await migrator.decryptAll(KEY);
    expect(used).toEqual([]);
  });

  it('reports progress over the files that need converting only, yielding before each one', async () => {
    const { inner, views, originals } = setup();
    const events: string[] = [];
    const migrator = createPhotoMigrator({
      inner,
      aes: nobleAes,
      randomBytes: rnd,
      views,
      yieldNow: () => {
        events.push('yield');
        return Promise.resolve();
      },
    });
    // one file already sealed: not counted
    const wrapped = createEncryptedPhotoFs({
      inner,
      mode: () => ({ kind: 'key', key: KEY }),
      aes: nobleAes,
      randomBytes: rnd,
      views,
    });
    wrapped.write('own', 'a', originals.get('own/a')!);
    await migrator.encryptAll(KEY, (done, total) => events.push(`${done}/${total}`));
    expect(events).toEqual(['0/5', ...[1, 2, 3, 4, 5].flatMap((n) => ['yield', `${n}/5`])]);
  });

  it('with nothing to convert, reports 0/0 once and never yields', async () => {
    const { inner, views } = setup();
    let yields = 0;
    const migrator = createPhotoMigrator({
      inner,
      aes: nobleAes,
      randomBytes: rnd,
      views,
      yieldNow: () => {
        yields++;
        return Promise.resolve();
      },
    });
    const progress: string[] = [];
    await migrator.decryptAll(KEY, (d, t) => progress.push(`${d}/${t}`));
    expect(progress).toEqual(['0/0']);
    expect(yields).toBe(0);
  });

  it('a file deleted or already converted while the run waits is skipped, not a failure', async () => {
    const { inner, views } = setup();
    let n = 0;
    const migrator = createPhotoMigrator({
      inner,
      aes: nobleAes,
      randomBytes: rnd,
      views,
      yieldNow: () => {
        // before the first file: the app deletes own/b
        if (n++ === 0) inner.files.own.delete('b');
        return Promise.resolve();
      },
    });
    await migrator.encryptAll(KEY);
    expect(inner.files.own.has('b')).toBe(false);
    expect(isSealed(inner.files.shared.get('a')!)).toBe(true);
  });
});
