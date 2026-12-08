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
  it('encryptAll seals every file in all three folders and leaves them readable through the wrapper', () => {
    const { inner, views, migrator, wrapped, originals } = setup();
    views.write('own-a.jpg', jpeg(1));
    migrator.encryptAll(KEY);
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(isSealed(inner.files[folder].get(id)!)).toBe(true);
        expect(wrapped.read(folder, id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
    expect(views.files.size).toBe(0);
  });

  it('decryptAll restores the original bytes', () => {
    const { inner, views, migrator, originals } = setup();
    migrator.encryptAll(KEY);
    views.write('own-a.jpg', jpeg(1));
    migrator.decryptAll(KEY);
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(inner.files[folder].get(id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
    expect(views.files.size).toBe(0);
  });

  it('running encryptAll twice changes nothing the second time', () => {
    const { migrator, snapshot } = setup();
    migrator.encryptAll(KEY);
    const first = snapshot();
    migrator.encryptAll(KEY);
    const second = snapshot();
    expect(second.size).toBe(first.size);
    for (const [k, v] of first) expect(second.get(k)).toBe(v); // same bytes object: not rewritten
  });

  it('running decryptAll twice changes nothing the second time', () => {
    const { migrator, snapshot } = setup();
    migrator.decryptAll(KEY); // all plaintext already
    const first = snapshot();
    migrator.decryptAll(KEY);
    for (const [k, v] of first) expect(snapshot().get(k)).toBe(v);
  });

  it('a half-sealed folder (some files already sealed) ends fully sealed', () => {
    const { inner, migrator, wrapped, originals } = setup();
    wrapped.write('own', 'a', originals.get('own/a')!);
    const sealedA = inner.files.own.get('a');
    expect(isSealed(sealedA!)).toBe(true);
    migrator.encryptAll(KEY);
    expect(inner.files.own.get('a')).toBe(sealedA); // already sealed: left alone
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(isSealed(inner.files[folder].get(id)!)).toBe(true);
        expect(wrapped.read(folder, id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
  });

  it('a failing file does not stop the others and the error is rethrown', () => {
    const { inner, views, migrator } = setup();
    const boom = new Error('disk full');
    const replace = inner.replace;
    inner.replace = (folder, id, bytes) => {
      if (folder === 'own' && id === 'a') throw boom;
      replace(folder, id, bytes);
    };
    views.write('own-b.jpg', jpeg(1));
    expect(() => migrator.encryptAll(KEY)).toThrow(boom);
    expect(isSealed(inner.files.own.get('a')!)).toBe(false);
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        if (folder === 'own' && id === 'a') continue;
        expect(isSealed(inner.files[folder].get(id)!)).toBe(true);
      }
    }
    expect(views.files.size).toBe(0);
  });

  it('decryptAll with a file that cannot be opened leaves it sealed, converts the rest and rethrows', () => {
    const { inner, migrator } = setup();
    migrator.encryptAll(KEY);
    const bad = inner.files.shared.get('b')!.slice();
    bad[bad.length - 1] ^= 1;
    inner.files.shared.set('b', bad);
    expect(() => migrator.decryptAll(KEY)).toThrow();
    expect(inner.files.shared.get('b')).toEqual(bad);
    expect(isSealed(inner.files.own.get('a')!)).toBe(false);
    expect(isSealed(inner.files.staging.get('b')!)).toBe(false);
  });

  it('the old bytes stay until the new ones are written', () => {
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
    expect(() => migrator.encryptAll(KEY)).toThrow('write failed');
    expect(inner.files.staging.get('b')).toEqual(originals.get('staging/b'));
    expect(wrapped.read('staging', 'b')).toEqual(originals.get('staging/b'));
    migrator.encryptAll(KEY);
    expect(isSealed(inner.files.staging.get('b')!)).toBe(true);
    expect(wrapped.read('staging', 'b')).toEqual(originals.get('staging/b'));
  });

  it('a cipher whose output does not open again never replaces the plaintext', () => {
    const { inner, views, originals } = setup();
    const broken = {
      seal: nobleAes.seal,
      open: () => new Uint8Array([1, 2, 3]),
    };
    const migrator = createPhotoMigrator({ inner, aes: broken, randomBytes: rnd, views });
    expect(() => migrator.encryptAll(KEY)).toThrow();
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(inner.files[folder].get(id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
  });

  it('a round trip that differs in one byte (same length) never replaces the plaintext', () => {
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
    expect(() => migrator.encryptAll(KEY)).toThrow('round-trip');
    for (const folder of FOLDERS) {
      for (const id of ['a', 'b']) {
        expect(inner.files[folder].get(id)).toEqual(originals.get(`${folder}/${id}`));
      }
    }
  });

  it('never writes through write, move or remove (only replace)', () => {
    const { inner, migrator } = setup();
    const used: string[] = [];
    inner.write = () => void used.push('write');
    inner.move = () => void used.push('move');
    inner.remove = () => void used.push('remove');
    migrator.encryptAll(KEY);
    migrator.decryptAll(KEY);
    expect(used).toEqual([]);
  });
});
