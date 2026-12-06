function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local 'HH:mm' of a date. */
export function toTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local 'YYYY-MM-DD' + 'HH:mm' -> epoch ms. */
export function toEpoch(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, min] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, h, min, 0, 0).getTime();
}
