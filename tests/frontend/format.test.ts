import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCell,
  formatCount,
  formatDelimiter,
  formatPercentage,
  formatScore,
  formatThreshold,
} from '../../frontend/src/lib/format';

describe('format', () => {
  it('formats an anomaly score with 4 decimals', () => {
    expect(formatScore(0.9123)).toBe('0.9123');
    expect(formatScore(0.2)).toBe('0.2000');
    expect(formatScore(1)).toBe('1.0000');
  });

  it('honours a different number of decimals', () => {
    expect(formatScore(0.91234, 2)).toBe('0.91');
  });

  it('formats the percentage of anomalies with 2 decimals', () => {
    expect(formatPercentage(5)).toBe('5.00%');
    expect(formatPercentage(16.67)).toBe('16.67%');
  });

  it('formats counts with thousands separators', () => {
    expect(formatCount(1200)).toBe('1,200');
    expect(formatCount(12)).toBe('12');
  });

  it('shows an em dash when there is no threshold score', () => {
    expect(formatThreshold(null)).toBe('\u2014');
    expect(formatThreshold(0.7412)).toBe('0.7412');
  });

  it('formats byte counts', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(10485760)).toBe('10.0 MiB');
  });

  it('shows an em dash for a missing cell', () => {
    expect(formatCell(null)).toBe('\u2014');
    expect(formatCell('north')).toBe('north');
  });

  it('names the detected delimiter', () => {
    expect(formatDelimiter(',')).toBe('comma');
    expect(formatDelimiter(';')).toBe('semicolon');
    expect(formatDelimiter('\t')).toBe('tab');
    expect(formatDelimiter('|')).toBe('pipe');
    expect(formatDelimiter('')).toBe('none (single column)');
  });
});
