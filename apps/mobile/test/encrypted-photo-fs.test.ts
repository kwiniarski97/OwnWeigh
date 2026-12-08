import { describe, expect, it, vi } from 'vitest';
import {
  createEncryptedPhotoFs,
  PhotoLockedError,
  type PhotoKeyMode,
} from '../src/features/photos/encrypted-photo-fs';
import { nobleAes, PhotoCryptoError } from '../src/features/photos/photo-cipher';
import { makeMemoryPhotoFs, makeMemoryViewStore } from './helpers/photo-fs';

const KEY = new Uint8Array(32).fill(7);
const OTHER_KEY = new Uint8Array(32).fill(9);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const rnd = (n: number) => new Uint8Array(n).map((_, i) => i + 1);

function setup(initial: PhotoKeyMode = { kind: 'key', key: KEY }) {
  const state = { mode: initial };
  const inner = makeMemoryPhotoFs();
  const views = makeMemoryViewStore();
  const fs = createEncryptedPhotoFs({
    inner,
    mode: () => state.mode,
    aes: nobleAes,
    randomBytes: rnd,
    views,
  });
  return { state, inner, views, fs };
}

describe('createEncryptedPhotoFs', () => {
  it('write in mode key stores a sealed file', () => {
    const { fs, inner } = setup();
    fs.write('own', 'a', JPEG);
    expect(inner.files.own.get('a')).not.toEqual(JPEG);
    expect(fs.read('own', 'a')).toEqual(JPEG);
  });

  it('a stored file is not the plaintext', () => {
    const { fs, inner } = setup();
    fs.write('own', 'a', JPEG);
    const raw = inner.files.own.get('a')!;
    expect(raw).not.toEqual(JPEG);
    expect(new TextDecoder().decode(raw.subarray(0, 4))).toBe('OWP1');
  });

  it('write in mode off stores plaintext', () => {
    const { fs, inner } = setup({ kind: 'off' });
    fs.write('own', 'a', JPEG);
    expect(inner.files.own.get('a')).toEqual(JPEG);
  });

  it('write in mode locked throws and writes nothing', () => {
    const { fs, inner } = setup({ kind: 'locked' });
    expect(() => fs.write('own', 'a', JPEG)).toThrow(PhotoLockedError);
    expect(inner.files.own.size).toBe(0);
  });

  it('read of a sealed file in mode locked throws PhotoLockedError', () => {
    const { fs, state } = setup();
    fs.write('own', 'a', JPEG);
    state.mode = { kind: 'locked' };
    expect(() => fs.read('own', 'a')).toThrow(PhotoLockedError);
  });

  it('a sealed file read in mode off throws PhotoLockedError', () => {
    const { fs, state } = setup();
    fs.write('own', 'a', JPEG);
    state.mode = { kind: 'off' };
    expect(() => fs.read('own', 'a')).toThrow(PhotoLockedError);
  });

  it('read with a wrong key throws PhotoCryptoError', () => {
    const { fs, state } = setup();
    fs.write('own', 'a', JPEG);
    state.mode = { kind: 'key', key: OTHER_KEY };
    expect(() => fs.read('own', 'a')).toThrow(PhotoCryptoError);
  });

  it('read of a plaintext file works in every mode', () => {
    const { fs, inner, state } = setup();
    inner.files.own.set('a', JPEG);
    for (const mode of [
      { kind: 'off' },
      { kind: 'locked' },
      { kind: 'key', key: KEY },
    ] as PhotoKeyMode[]) {
      state.mode = mode;
      expect(fs.read('own', 'a')).toEqual(JPEG);
    }
  });

  it('uri of a plaintext file is the inner uri', () => {
    const { fs, inner, views } = setup();
    inner.files.own.set('a', JPEG);
    expect(fs.uri('own', 'a')).toBe(inner.uri('own', 'a'));
    expect(views.files.size).toBe(0);
  });

  it('uri of a sealed file writes a decrypted view once and reuses it', () => {
    const { fs, views } = setup();
    fs.write('own', 'a', JPEG);
    const uri = fs.uri('own', 'a');
    expect(uri).toBe(views.uri('own-a.jpg'));
    expect(views.files.get('own-a.jpg')).toEqual(JPEG);
    views.files.set('own-a.jpg', Uint8Array.from([1]));
    expect(fs.uri('own', 'a')).toBe(uri);
    expect(views.files.get('own-a.jpg')).toEqual(Uint8Array.from([1]));
  });

  it('uri of a sealed file throws PhotoLockedError in modes locked and off, even with a view', () => {
    const { fs, state, views } = setup();
    fs.write('own', 'a', JPEG);
    fs.uri('own', 'a');
    expect(views.exists('own-a.jpg')).toBe(true);
    for (const kind of ['locked', 'off'] as const) {
      state.mode = { kind };
      expect(() => fs.uri('own', 'a')).toThrow(PhotoLockedError);
    }
  });

  it('move moves the raw bytes and drops both folders view files', () => {
    const { fs, inner, views } = setup();
    fs.write('staging', 'a', JPEG);
    const raw = inner.files.staging.get('a')!;
    fs.uri('staging', 'a');
    views.files.set('own-a.jpg', JPEG);
    fs.move('staging', 'own', 'a');
    expect(inner.files.own.get('a')).toBe(raw);
    expect(inner.files.staging.has('a')).toBe(false);
    expect(views.files.size).toBe(0);
    expect(fs.read('own', 'a')).toEqual(JPEG);
  });

  it('write drops the id view files', () => {
    const { fs, views } = setup();
    fs.write('own', 'a', JPEG);
    fs.uri('own', 'a');
    views.files.set('shared-a.jpg', JPEG);
    views.files.set('staging-a.jpg', JPEG);
    fs.write('own', 'a', Uint8Array.from([0xff, 0xd8, 0xff, 9]));
    expect(views.files.size).toBe(0);
  });

  it('remove drops the id view files and needs no key', () => {
    const { fs, state, views, inner } = setup();
    fs.write('own', 'a', JPEG);
    fs.uri('own', 'a');
    views.files.set('shared-a.jpg', JPEG);
    views.files.set('staging-a.jpg', JPEG);
    state.mode = { kind: 'locked' };
    fs.remove('own', 'a');
    expect(views.files.size).toBe(0);
    expect(inner.files.own.size).toBe(0);
  });

  it('removeAll clears the files and the view store', () => {
    const { fs, views, inner } = setup();
    fs.write('own', 'a', JPEG);
    fs.uri('own', 'a');
    fs.removeAll();
    expect(views.files.size).toBe(0);
    expect(inner.files.own.size).toBe(0);
  });

  it('exists and list never need the key', () => {
    const { fs, state } = setup();
    fs.write('own', 'a', JPEG);
    state.mode = { kind: 'locked' };
    expect(fs.exists('own', 'a')).toBe(true);
    expect(fs.list('own')).toEqual(['a']);
  });

  it('uri of a tampered sealed file throws PhotoCryptoError and writes no view', () => {
    const { fs, inner, views } = setup();
    fs.write('own', 'a', JPEG);
    const raw = inner.files.own.get('a')!.slice();
    raw[raw.length - 1] ^= 1;
    inner.files.own.set('a', raw);
    expect(() => fs.uri('own', 'a')).toThrow(PhotoCryptoError);
    expect(views.files.size).toBe(0);
  });

  it('uri of a plaintext file in mode off does not read the whole file', () => {
    const { fs, inner, state } = setup({ kind: 'off' });
    inner.files.own.set('a', JPEG);
    const spy = vi.spyOn(inner, 'read');
    expect(fs.uri('own', 'a')).toBe(inner.uri('own', 'a'));
    expect(spy).not.toHaveBeenCalled();
    state.mode = { kind: 'locked' };
    fs.uri('own', 'a');
    expect(spy).not.toHaveBeenCalled();
  });

  it('replace seals in mode key, stays plaintext in mode off, throws when locked, and drops views', () => {
    const { fs, inner, views, state } = setup();
    inner.files.own.set('a', JPEG);
    views.write('own-a.jpg', JPEG);
    views.write('staging-a.jpg', JPEG);
    fs.replace('own', 'a', JPEG);
    expect(new TextDecoder().decode(inner.files.own.get('a')!.subarray(0, 4))).toBe('OWP1');
    expect(fs.read('own', 'a')).toEqual(JPEG);
    expect(views.files.size).toBe(0);
    state.mode = { kind: 'off' };
    views.write('own-a.jpg', JPEG);
    fs.replace('own', 'a', JPEG);
    expect(inner.files.own.get('a')).toEqual(JPEG);
    expect(views.files.size).toBe(0);
    state.mode = { kind: 'locked' };
    views.write('own-a.jpg', JPEG);
    expect(() => fs.replace('own', 'a', Uint8Array.from([0xff, 0xd8, 0xff, 9]))).toThrow(
      PhotoLockedError,
    );
    expect(inner.files.own.get('a')).toEqual(JPEG);
    expect(views.files.size).toBe(0);
  });
});
