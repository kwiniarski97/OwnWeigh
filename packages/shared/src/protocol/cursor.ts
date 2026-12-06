export type Cursor = { vrev: number; id: string };

export function encodeCursor(c: Cursor): string {
  if (c.id === '' && c.vrev !== 0) throw new Error('Invalid cursor');
  return c.vrev === 0 && c.id === '' ? '0' : `${c.vrev}:${c.id}`;
}

export function decodeCursor(s: string): Cursor {
  if (s === '0') return { vrev: 0, id: '' };
  const m = /^(0|[1-9]\d*):([^:]+)$/.exec(s);
  if (!m) throw new Error('Invalid cursor');
  const vrev = Number(m[1]);
  if (!Number.isSafeInteger(vrev)) throw new Error('Invalid cursor');
  return { vrev, id: m[2]! };
}

export function compareCursor(a: Cursor, b: Cursor): number {
  if (a.vrev !== b.vrev) return a.vrev < b.vrev ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
