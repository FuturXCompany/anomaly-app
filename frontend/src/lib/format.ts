const countFormatter = new Intl.NumberFormat('en-US');

/** Thousands-separated integer, for example `1,200`. */
export function formatCount(value: number): string {
  return countFormatter.format(value);
}

/** An anomaly score with the documented number of decimals (4 by default). */
export function formatScore(score: number, decimals = 4): string {
  return score.toFixed(decimals);
}

/** The percentage of anomalies, always with 2 decimals, for example `5.00%`. */
export function formatPercentage(value: number): string {
  return `${value.toFixed(2)}%`;
}

/** The threshold score, or an em dash when no row was flagged. */
export function formatThreshold(score: number | null, decimals = 4): string {
  return score === null ? '\u2014' : score.toFixed(decimals);
}

/** A byte count in the units the API uses in its messages. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib.toFixed(1)} KiB`;
  return `${(kib / 1024).toFixed(1)} MiB`;
}

/** A raw cell value, with an em dash for a missing value. */
export function formatCell(value: string | null | undefined): string {
  return value === null || value === undefined || value === '' ? '\u2014' : value;
}

/** A human-readable name for the delimiter the parser detected. */
export function formatDelimiter(delimiter: string): string {
  switch (delimiter) {
    case ',':
      return 'comma';
    case ';':
      return 'semicolon';
    case '\t':
      return 'tab';
    case '|':
      return 'pipe';
    case '':
      return 'none (single column)';
    default:
      return delimiter;
  }
}
