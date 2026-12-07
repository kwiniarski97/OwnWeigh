import { describe, expect, it } from 'vitest';
import { parseExifDate } from '../src/features/photos/exif-date';

describe('parseExifDate', () => {
  it('reads the EXIF wall clock as local time', () => {
    expect(parseExifDate('2024:03:09 14:05:33')).toBe(new Date(2024, 2, 9, 14, 5).getTime());
  });
  it.each([undefined, null, 42, '', '0000:00:00 00:00:00', '2024:13:40 25:00:00', 'garbage'])(
    'returns undefined for %s',
    (v) => {
      expect(parseExifDate(v)).toBeUndefined();
    },
  );
});
