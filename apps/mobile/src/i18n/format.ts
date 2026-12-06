import i18n from './index';

export const DEFAULT_LANGUAGE = 'pl';

function number(lng: string, value: number, min: number, max: number): string {
  return new Intl.NumberFormat(lng, {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
  }).format(value);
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
