import { describe, expect, it } from 'vitest';
import { sweepPhotoFiles } from '../src/features/photos/photo-files';
import { makeMemoryPhotoFs } from './helpers/photo-fs';

const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

describe('sweepPhotoFiles', () => {
  it('sweep deletes own files without a live row and keeps the rest', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('own', 'a', bytes);
    fs.write('own', 'b', bytes);
    sweepPhotoFiles(fs, new Set(['a']), new Set());
    expect(fs.list('own')).toEqual(['a']);
  });

  it('sweep deletes cached files of photos no longer visible', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('shared', 'x', bytes);
    fs.write('shared', 'y', bytes);
    sweepPhotoFiles(fs, new Set(), new Set(['y']));
    expect(fs.list('shared')).toEqual(['y']);
  });

  it('a live own id does not keep a shared file of the same id, and vice versa', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('own', 's', bytes);
    fs.write('shared', 'o', bytes);
    sweepPhotoFiles(fs, new Set(['o']), new Set(['s']));
    expect(fs.list('own')).toEqual([]);
    expect(fs.list('shared')).toEqual([]);
  });

  it('sweep ignores the staging folder', () => {
    const fs = makeMemoryPhotoFs();
    fs.write('staging', 'unsaved', bytes);
    sweepPhotoFiles(fs, new Set(), new Set());
    expect(fs.list('staging')).toEqual(['unsaved']);
  });
});
