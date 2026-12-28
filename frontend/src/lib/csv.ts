import type { DetectionResult } from '../api/types';

export const CSV_BOM = '\uFEFF';
export const CSV_LINE_ENDING = '\r\n';
export const SCORE_COLUMN_HEADER = 'Anomaly Score';
export const STATUS_COLUMN_HEADER = 'Status';

/**
 * Quotes a field when it contains a comma, a double quote or a line break, and
 * doubles the double quotes inside it (RFC 4180).
 */
export function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Serialises the detection result: every original column in file order, then the
 * anomaly score and the status. The rows are written in `row_index` order, the
 * same order the results table renders them in.
 */
export function buildCsv(results: DetectionResult): string {
  const decimals = results.summary.score_decimals ?? 4;
  const header = [
    ...results.columns.map((column) => escapeCsvField(column.name)),
    SCORE_COLUMN_HEADER,
    STATUS_COLUMN_HEADER,
  ];
  const lines = [header.join(',')];

  const rows = [...results.rows].sort((a, b) => a.row_index - b.row_index);
  for (const row of rows) {
    const fields = results.columns.map((_, index) => escapeCsvField(row.values[index] ?? ''));
    fields.push(row.score.toFixed(decimals));
    fields.push(row.status);
    lines.push(fields.join(','));
  }

  return CSV_BOM + lines.join(CSV_LINE_ENDING) + CSV_LINE_ENDING;
}

/** `<original name without .csv>_anomalies_<YYYYMMDD-HHmmss>.csv` */
export function buildFileName(originalName: string, date: Date = new Date()): string {
  const base = originalName.replace(/\.csv$/i, '') || 'dataset';
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${base}_anomalies_${stamp}.csv`;
}

/** Triggers a browser download of the serialised CSV. */
export function downloadCsv(fileName: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
