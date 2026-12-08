import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory stand-in for expo-file-system 58 with its throw rules:
// delete/moveSync throw on a missing source, moveSync throws on an existing target. Like the real
// iOS/Android code, an overwrite move deletes the target first and then moves (not atomic);
// `failAfterTargetDelete` makes the next such move throw between the two steps.
const mem = vi.hoisted(() => {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>();
  const closed: string[] = [];
  const faults = { failAfterTargetDelete: 0 };
  const join = (parts: unknown[]) =>
    parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return dirs.has(this.uri);
    }
    create() {
      // intermediates: every parent exists too
      const parts = this.uri.split('/');
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    delete() {
      if (!dirs.has(this.uri)) throw new Error('missing dir');
      for (const d of [...dirs]) if (d === this.uri || d.startsWith(`${this.uri}/`)) dirs.delete(d);
      for (const k of [...files.keys()]) if (k.startsWith(`${this.uri}/`)) files.delete(k);
    }
    list() {
      return [...files.keys()]
        .filter((k) => k.slice(0, k.lastIndexOf('/')) === this.uri)
        .map((k) => new File(k));
    }
  }
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get name() {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get exists() {
      return files.has(this.uri);
    }
    create() {
      if (files.has(this.uri)) throw new Error('exists');
      files.set(this.uri, new Uint8Array());
    }
    writeSync(bytes: Uint8Array) {
      files.set(this.uri, bytes.slice());
    }
    open() {
      const b = files.get(this.uri);
      if (!b) throw new Error('missing file');
      return {
        readBytesSync: (n: number) => b.slice(0, n),
        close: () => void closed.push(this.uri),
      };
    }
    bytesSync() {
      const b = files.get(this.uri);
      if (!b) throw new Error('missing file');
      return b;
    }
    delete() {
      if (!files.delete(this.uri)) throw new Error('missing file');
    }
    moveSync(target: File, opts?: { overwrite?: boolean }) {
      const b = files.get(this.uri);
      if (!b) throw new Error('missing source');
      if (files.has(target.uri)) {
        if (!opts?.overwrite) throw new Error('target exists');
        files.delete(target.uri);
        if (faults.failAfterTargetDelete > 0) {
          faults.failAfterTargetDelete--;
          throw new Error('move failed after deleting the target');
        }
      }
      files.delete(this.uri);
      files.set(target.uri, b);
      this.uri = target.uri;
    }
  }
  return {
    files,
    dirs,
    closed,
    faults,
    Directory,
    File,
    Paths: { document: new Directory('doc'), cache: new Directory('cache') },
  };
});

vi.mock('expo-file-system', () => ({
  Directory: mem.Directory,
  File: mem.File,
  FileMode: { ReadOnly: 0 },
  Paths: mem.Paths,
}));

import {
  createNativePhotoFs,
  removeAllPhotoFolders,
} from '../src/features/photos/photo-files-native';

const A = new Uint8Array([1]);
const B = new Uint8Array([2]);

describe('createNativePhotoFs', () => {
  beforeEach(() => {
    mem.files.clear();
    mem.dirs.clear();
    mem.faults.failAfterTargetDelete = 0;
  });

  it('move from staging replaces an existing own file', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    fs.write('staging', 'p', B);
    fs.move('staging', 'own', 'p');
    expect(Array.from(fs.read('own', 'p'))).toEqual([2]);
    expect(fs.exists('staging', 'p')).toBe(false);
  });

  it('readHead returns at most the first bytes and closes the handle', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', new Uint8Array([1, 2, 3, 4, 5]));
    fs.write('own', 'short', A);
    mem.closed.length = 0;
    expect(Array.from(fs.readHead('own', 'p', 4))).toEqual([1, 2, 3, 4]);
    expect(Array.from(fs.readHead('own', 'short', 4))).toEqual([1]);
    expect(mem.closed).toHaveLength(2);
  });

  it('a failed move leaves the existing target file alone', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    expect(() => fs.move('staging', 'own', 'p')).toThrow();
    expect(fs.exists('own', 'p')).toBe(true);
  });

  it('list, remove and removeAll stay inside the account folders', () => {
    const fs = createNativePhotoFs('acc');
    const other = createNativePhotoFs('other');
    fs.write('own', 'a', A);
    fs.write('shared', 'b', A);
    other.write('own', 'c', A);
    expect(fs.list('own')).toEqual(['a']);
    fs.remove('own', 'missing');
    fs.removeAll();
    expect(fs.list('own')).toEqual([]);
    expect(fs.list('shared')).toEqual([]);
    expect(other.list('own')).toEqual(['c']);
  });

  it('replace swaps the bytes through a .tmp file and leaves no .tmp behind', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    fs.replace('own', 'p', B);
    expect(Array.from(fs.read('own', 'p'))).toEqual([2]);
    expect([...mem.files.keys()]).toEqual(['doc/photos/acc/p.jpg']);
  });

  it('replace over a leftover .tmp file still works', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    mem.files.set('doc/photos/acc/p.jpg.tmp', new Uint8Array([9, 9, 9]));
    fs.replace('own', 'p', B);
    expect(Array.from(fs.read('own', 'p'))).toEqual([2]);
    expect(mem.files.has('doc/photos/acc/p.jpg.tmp')).toBe(false);
  });

  it('a failed replace keeps the old file and removes the .tmp file', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    const moveSync = mem.File.prototype.moveSync;
    mem.File.prototype.moveSync = () => {
      throw new Error('disk full');
    };
    try {
      expect(() => fs.replace('own', 'p', B)).toThrow('disk full');
    } finally {
      mem.File.prototype.moveSync = moveSync;
    }
    expect(Array.from(fs.read('own', 'p'))).toEqual([1]);
    expect([...mem.files.keys()]).toEqual(['doc/photos/acc/p.jpg']);
  });

  it('list deletes a .tmp file whose .jpg still exists', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    mem.files.set('doc/photos/acc/p.jpg.tmp', B);
    expect(fs.list('own')).toEqual(['p']);
    expect([...mem.files.keys()]).toEqual(['doc/photos/acc/p.jpg']);
    expect(Array.from(fs.read('own', 'p'))).toEqual([1]);
  });

  it('only a .tmp exists: list promotes it and read returns its bytes', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    mem.files.set('doc/photos/acc/q.jpg.tmp', B); // killed between the target delete and the rename
    expect(fs.list('own').sort()).toEqual(['p', 'q']);
    expect([...mem.files.keys()].sort()).toEqual(['doc/photos/acc/p.jpg', 'doc/photos/acc/q.jpg']);
    expect(Array.from(fs.read('own', 'q'))).toEqual([2]);
  });

  it('target deleted, then the move threw: the photo is still there after list', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    mem.faults.failAfterTargetDelete = 1;
    // replace promotes the complete .tmp itself; either way the new bytes survive
    expect(() => fs.replace('own', 'p', B)).toThrow('move failed after deleting the target');
    expect(fs.list('own')).toEqual(['p']);
    expect(Array.from(fs.read('own', 'p'))).toEqual([2]);
    expect(mem.files.has('doc/photos/acc/p.jpg.tmp')).toBe(false);
  });

  it('target deleted, move threw and the promotion failed too: list recovers the .tmp later', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'p', A);
    mem.faults.failAfterTargetDelete = 1;
    const moveSync = mem.File.prototype.moveSync;
    let calls = 0;
    mem.File.prototype.moveSync = function (this: InstanceType<typeof mem.File>, t, o) {
      calls++;
      if (calls === 2) throw new Error('promotion failed');
      return moveSync.call(this, t, o);
    };
    try {
      expect(() => fs.replace('own', 'p', B)).toThrow('move failed after deleting the target');
    } finally {
      mem.File.prototype.moveSync = moveSync;
    }
    expect(mem.files.has('doc/photos/acc/p.jpg')).toBe(false);
    expect(mem.files.has('doc/photos/acc/p.jpg.tmp')).toBe(true); // the only copy was kept
    expect(fs.list('own')).toEqual(['p']);
    expect(Array.from(fs.read('own', 'p'))).toEqual([2]);
  });

  it('replace with only a leftover .tmp (target missing) promotes it first, then replaces', () => {
    const fs = createNativePhotoFs('acc');
    fs.write('own', 'x', A); // creates the folder
    mem.files.set('doc/photos/acc/p.jpg.tmp', A);
    fs.replace('own', 'p', B);
    expect(Array.from(fs.read('own', 'p'))).toEqual([2]);
    expect(mem.files.has('doc/photos/acc/p.jpg.tmp')).toBe(false);
  });

  it("removeAllPhotoFolders deletes every account's own, shared and staging files", () => {
    const fs = createNativePhotoFs('acc');
    const other = createNativePhotoFs('other');
    fs.write('own', 'a', A);
    fs.write('shared', 'b', A);
    fs.write('staging', 'c', A);
    other.write('own', 'd', A);
    mem.files.set('cache/other.txt', A);
    removeAllPhotoFolders();
    expect([...mem.files.keys()]).toEqual(['cache/other.txt']);
    removeAllPhotoFolders(); // nothing left: no error
  });

  it('removeAllPhotoFolders also removes the photo-view folder', () => {
    createNativePhotoFs('acc').write('own', 'a', A);
    mem.files.set('cache/photo-view/acc/own-a.jpg', A);
    mem.files.set('cache/photo-view/other/own-b.jpg', A);
    mem.dirs.add('cache/photo-view');
    mem.dirs.add('cache/photo-view/acc');
    mem.dirs.add('cache/photo-view/other');
    removeAllPhotoFolders();
    expect([...mem.files.keys()]).toEqual([]);
  });
});
