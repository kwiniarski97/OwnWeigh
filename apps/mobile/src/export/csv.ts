const NUMERIC = /^[+-]?\d+([.,]\d+)?$/;

function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (typeof value === 'number' || typeof value === 'boolean') {
    s = String(value);
  } else if (typeof value === 'string') {
    // Spreadsheet formula injection: only text can be mistaken for a formula, plain numbers stay as they are.
    s = /^[=+\-@\t\r]/.test(value) && !NUMERIC.test(value) ? `'${value}` : value;
  } else {
    s = JSON.stringify(value);
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV with CRLF line endings and a UTF-8 BOM so spreadsheets read Polish characters. */
export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const lines = [columns.map(cell).join(',')];
  for (const row of rows) lines.push(columns.map((c) => cell(row[c])).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
