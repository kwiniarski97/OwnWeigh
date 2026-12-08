import { calendarDaysBetween } from './calendar-days';
import i18n from './index';

export const DEFAULT_LANGUAGE = 'pl';

function number(lng: string, value: number, min: number, max: number): string {
  return new Intl.NumberFormat(lng, {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  }).format(value);
}

/** A plain number with a fixed count of fraction digits, in the locale's decimal separator ('98,5'). */
export function formatDecimal(
  value: number,
  digits: number,
  lng: string = DEFAULT_LANGUAGE,
): string {
  return number(lng, value, digits, digits);
}

export function formatKg(kg: number, lng: string = DEFAULT_LANGUAGE): string {
  return `${number(lng, kg, 1, 1)} kg`;
}

export function formatCm(cm: number, lng: string = DEFAULT_LANGUAGE): string {
  return `${number(lng, cm, 0, 2)} cm`;
}

export function formatMg(mg: number, lng: string = DEFAULT_LANGUAGE): string {
  return `${number(lng, mg, 0, 2)} mg`;
}

export function formatDayMonth(d: Date, lng: string = DEFAULT_LANGUAGE): string {
  return new Intl.DateTimeFormat(lng, { day: 'numeric', month: 'long' }).format(d);
}

/** Short day and month for chart axes, where the long month name makes neighbouring labels collide. */
export function formatDayMonthShort(d: Date, lng: string = DEFAULT_LANGUAGE): string {
  return new Intl.DateTimeFormat(lng, { day: 'numeric', month: 'short' }).format(d);
}

export function formatDate(d: Date, lng: string = DEFAULT_LANGUAGE): string {
  return new Intl.DateTimeFormat(lng, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export function formatTime(d: Date, lng: string = DEFAULT_LANGUAGE): string {
  return new Intl.DateTimeFormat(lng, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

export function formatRelativeDays(n: number, lng: string = DEFAULT_LANGUAGE): string {
  return i18n.t('common.days', { count: n, lng });
}

/** "przed chwilą", "5 min temu", "3 godz. temu", "2 dni temu" for how long ago `then` was. */
export function formatTimeAgo(then: number, now: number, lng: string = DEFAULT_LANGUAGE): string {
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 1) return i18n.t('common.justNow', { lng });
  if (minutes < 60) return i18n.t('common.agoMinutes', { count: minutes, lng });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return i18n.t('common.agoHours', { count: hours, lng });
  return i18n.t('common.agoDays', { count: Math.floor(hours / 24), lng });
}

/** Parses a typed number with a Polish decimal comma or a dot: '92,4' -> 92.4. Null for anything else. */
export function parseDecimal(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** "niedziela, 18:00" for the weekday and time of a shot slot. */
export function formatWeekdayTime(d: Date, lng: string = DEFAULT_LANGUAGE): string {
  const day = new Intl.DateTimeFormat(lng, { weekday: 'long' }).format(d);
  return `${day}, ${formatTime(d, lng)}`;
}

/** "Wtorek, 8 grudnia" for the date line at the top of Today. */
export function formatWeekdayDate(d: Date, lng: string = DEFAULT_LANGUAGE): string {
  const text = new Intl.DateTimeFormat(lng, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
  return text.charAt(0).toLocaleUpperCase(lng) + text.slice(1);
}

/** "dziś", "wczoraj", "3 dni temu": calendar days since `then`, not 24 h blocks. */
export function formatDaysAgo(then: number, now: number, lng: string = DEFAULT_LANGUAGE): string {
  const days = calendarDaysBetween(then, now);
  if (days === 0) return i18n.t('common.dayToday', { lng });
  if (days === 1) return i18n.t('common.dayYesterday', { lng });
  return i18n.t('common.agoDays', { count: days, lng });
}

/**
 * Age for a list row: hours and minutes within today, calendar days ("wczoraj", "3 dni temu")
 * before that, so it never disagrees with `formatDaysAgo`.
 */
export function formatEntryAge(then: number, now: number, lng: string = DEFAULT_LANGUAGE): string {
  return calendarDaysBetween(then, now) === 0
    ? formatTimeAgo(then, now, lng)
    : formatDaysAgo(then, now, lng);
}

/** "−0,6 kg" / "+1,2 kg" with a real minus sign; the caller handles a zero change. */
export function formatKgDelta(deltaKg: number, lng: string = DEFAULT_LANGUAGE): string {
  return `${deltaKg < 0 ? '\u2212' : '+'}${formatKg(Math.abs(deltaKg), lng)}`;
}

/** "0,25 → 0,5 mg" for a dose change; just "0,5 mg" when there is no previous dose. */
export function formatDoseChange(
  previousMg: number | null,
  mg: number,
  lng: string = DEFAULT_LANGUAGE,
): string {
  return previousMg === null
    ? formatMg(mg, lng)
    : `${number(lng, previousMg, 0, 2)} \u2192 ${formatMg(mg, lng)}`;
}

/**
 * Section heading for a day: "Dziś", "Wczoraj", otherwise "pon., 7 grudnia", with the year only
 * when it is not the current one.
 */
export function formatDayHeading(d: Date, now: number, lng: string = DEFAULT_LANGUAGE): string {
  const days = calendarDaysBetween(d.getTime(), now);
  const today = new Date(now);
  const sameDay =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  const upper = (text: string) => text.charAt(0).toLocaleUpperCase(lng) + text.slice(1);
  if (sameDay) return upper(i18n.t('common.dayToday', { lng }));
  if (days === 1 && d.getTime() < now) return upper(i18n.t('common.dayYesterday', { lng }));
  return new Intl.DateTimeFormat(lng, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' as const }),
  }).format(d);
}
