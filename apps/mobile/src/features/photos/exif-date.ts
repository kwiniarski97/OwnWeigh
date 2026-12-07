/**
 * EXIF 'YYYY:MM:DD HH:MM:SS' (no time zone: the camera's wall clock) -> epoch ms read as local time,
 * or undefined when missing or not a real date.
 */
export function parseExifDate(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(value.trim());
  if (!m) return undefined;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const date = new Date(y, mo - 1, d, h, mi, 0, 0);
  const valid =
    y >= 1970 &&
    date.getFullYear() === y &&
    date.getMonth() === mo - 1 &&
    date.getDate() === d &&
    date.getHours() === h;
  return valid ? date.getTime() : undefined;
}
