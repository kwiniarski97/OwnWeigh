import { describe, expect, it } from 'vitest';
import {
  formatDecimal,
  formatCm,
  formatDate,
  formatDayHeading,
  formatDayMonth,
  formatDoseChange,
  formatKgDelta,
  formatKg,
  formatMg,
  formatRelativeDays,
  formatTime,
  parseDecimal,
} from '../src/i18n/format';
import { initI18n } from '../src/i18n';

describe('format (pl)', () => {
  it('formats kg with one decimal', () => {
    expect(formatKg(92.4)).toBe('92,4 kg');
    expect(formatKg(90)).toBe('90,0 kg');
  });
  it('formats cm and mg with up to two decimals', () => {
    expect(formatMg(0.25)).toBe('0,25 mg');
    expect(formatMg(2.5)).toBe('2,5 mg');
    expect(formatMg(5)).toBe('5 mg');
    expect(formatCm(81.55)).toBe('81,55 cm');
    expect(formatCm(80)).toBe('80 cm');
  });
  it('formats dates with the genitive month and 24h time', () => {
    expect(formatDayMonth(new Date(2026, 11, 6))).toBe('6 grudnia');
    expect(formatDate(new Date(2026, 11, 6))).toBe('6 grudnia 2026');
    expect(formatTime(new Date(2026, 11, 6, 18, 0))).toBe('18:00');
    expect(formatTime(new Date(2026, 11, 6, 7, 5))).toBe('07:05');
  });
  it('formats relative days via plural keys', async () => {
    await initI18n('pl');
    expect(formatRelativeDays(1)).toBe('1 dzień');
    expect(formatRelativeDays(3)).toBe('3 dni');
    expect(formatRelativeDays(5)).toBe('5 dni');
    expect(formatRelativeDays(22)).toBe('22 dni');
    expect(formatRelativeDays(2)).toBe('2 dni');
    expect(formatRelativeDays(12)).toBe('12 dni');
    expect(formatRelativeDays(25)).toBe('25 dni');
  });
});

describe('formatTimeAgo', () => {
  it('formats minutes, hours and days in Polish', async () => {
    const { initI18n } = await import('../src/i18n');
    const { formatTimeAgo } = await import('../src/i18n/format');
    await initI18n('pl');
    const now = 10_000_000_000;
    expect(formatTimeAgo(now - 20_000, now)).toBe('przed chwilą');
    expect(formatTimeAgo(now - 5 * 60_000, now)).toBe('5 min temu');
    expect(formatTimeAgo(now - 3 * 3_600_000, now)).toBe('3 godz. temu');
    expect(formatTimeAgo(now - 25 * 3_600_000, now)).toBe('1 dzień temu');
    expect(formatTimeAgo(now - 5 * 86_400_000, now)).toBe('5 dni temu');
  });
});

describe('formatWeekdayDate and formatDaysAgo', () => {
  it('formats the date line and calendar-day age in Polish', async () => {
    const { initI18n } = await import('../src/i18n');
    const { formatWeekdayDate, formatDaysAgo } = await import('../src/i18n/format');
    await initI18n('pl');
    expect(formatWeekdayDate(new Date(2026, 11, 8, 9, 0))).toBe('Wtorek, 8 grudnia');
    const now = new Date(2026, 11, 8, 0, 30).getTime();
    expect(formatDaysAgo(new Date(2026, 11, 7, 23, 50).getTime(), now)).toBe('wczoraj');
    expect(formatDaysAgo(new Date(2026, 11, 8, 0, 5).getTime(), now)).toBe('dziś');
    expect(formatDaysAgo(new Date(2026, 11, 5, 12, 0).getTime(), now)).toBe('3 dni temu');
  });
});

describe('parseDecimal', () => {
  it('accepts a decimal comma or dot', () => {
    expect(parseDecimal('92,4')).toBe(92.4);
    expect(parseDecimal(' 92.4 ')).toBe(92.4);
    expect(parseDecimal('90')).toBe(90);
  });
  it('returns null for anything else', () => {
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('9,2,1')).toBeNull();
    expect(parseDecimal('1e3')).toBeNull();
    expect(parseDecimal('-5')).toBeNull();
  });
});

describe('formatDecimal', () => {
  it('uses the Polish decimal comma', () => {
    expect(formatDecimal(98.5, 1)).toBe('98,5');
    expect(formatDecimal(98.4, 0)).toBe('98');
  });
});

describe('timeline formatting', () => {
  it('formats kg deltas with a real minus sign', () => {
    expect(formatKgDelta(-0.6)).toBe('−0,6 kg');
    expect(formatKgDelta(1.2)).toBe('+1,2 kg');
  });
  it('shows the previous dose of a dose change when there is one', () => {
    expect(formatDoseChange(0.25, 0.5)).toBe('0,25 → 0,5 mg');
    expect(formatDoseChange(null, 0.5)).toBe('0,5 mg');
  });
  it('headlines days as today, yesterday, weekday and date, year only when not current', async () => {
    await initI18n('pl');
    const now = new Date(2026, 11, 8, 15, 0).getTime();
    expect(formatDayHeading(new Date(2026, 11, 8), now)).toBe('Dziś');
    expect(formatDayHeading(new Date(2026, 11, 7), now)).toBe('Wczoraj');
    expect(formatDayHeading(new Date(2026, 11, 5), now)).toBe('sob., 5 grudnia');
    expect(formatDayHeading(new Date(2025, 11, 5), now)).toBe('pt., 5 grudnia 2025');
  });
});
