import { describe, expect, it } from 'vitest';
import {
  CSV_BOM,
  buildCsv,
  buildFileName,
  escapeCsvField,
} from '../../frontend/src/lib/csv';
import { results } from './fixtures';

describe('escapeCsvField', () => {
  it('leaves a plain value untouched', () => {
    expect(escapeCsvField('north')).toBe('north');
  });

  it('quotes a value containing a comma', () => {
    expect(escapeCsvField('gift wrap, express')).toBe('"gift wrap, express"');
  });

  it('doubles the double quotes inside a quoted value', () => {
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
  });

  it('quotes a value containing a line break', () => {
    expect(escapeCsvField('line one\nline two')).toBe('"line one\nline two"');
    expect(escapeCsvField('line one\r\nline two')).toBe('"line one\r\nline two"');
  });

  it('keeps non-ASCII characters as they are', () => {
    expect(escapeCsvField('M\u00fcnchen')).toBe('M\u00fcnchen');
  });
});

describe('buildCsv', () => {
  const csv = buildCsv(results);
  const lines = csv.slice(CSV_BOM.length).split('\r\n');

  it('starts with a UTF-8 byte-order mark', () => {
    expect(csv.startsWith(CSV_BOM)).toBe(true);
  });

  it('writes the original columns then the score and the status', () => {
    expect(lines[0]).toBe('date,amount,quantity,region,notes,Anomaly Score,Status');
  });

  it('writes one line per row in row_index order', () => {
    expect(lines[1]).toBe('2024-01-01,12.5,3,north,gift wrap,0.1023,Normal');
    expect(lines[2]).toBe('2024-01-02,,7,south,pallet,0.9123,Anomaly');
    expect(lines).toHaveLength(14);
  });

  it('writes a missing value as an empty field', () => {
    expect(lines[2].split(',')[1]).toBe('');
  });

  it('writes the score with 4 decimals', () => {
    expect(lines[3].split(',')[5]).toBe('0.2000');
  });

  it('writes the rows in row_index order even when the array is shuffled', () => {
    const shuffled = { ...results, rows: [...results.rows].reverse() };
    const shuffledLines = buildCsv(shuffled).slice(CSV_BOM.length).split('\r\n');
    expect(shuffledLines[1]).toBe(lines[1]);
    expect(shuffledLines[12]).toBe(lines[12]);
  });

  it('quotes a value that contains a comma', () => {
    const withComma = {
      ...results,
      rows: [
        {
          ...results.rows[0],
          values: ['2024-01-01', '12.5', '3', 'north', 'gift wrap, express'],
        },
      ],
    };
    const line = buildCsv(withComma).slice(CSV_BOM.length).split('\r\n')[1];
    expect(line).toBe('2024-01-01,12.5,3,north,"gift wrap, express",0.1023,Normal');
  });

  it('still writes every row when no anomaly was found', () => {
    const allNormal = {
      ...results,
      summary: { ...results.summary, anomaly_count: 0, threshold_score: null },
      rows: results.rows.map((row) => ({ ...row, status: 'Normal' as const })),
    };
    const allNormalLines = buildCsv(allNormal).slice(CSV_BOM.length).split('\r\n');
    expect(allNormalLines).toHaveLength(14);
    expect(allNormalLines.slice(1, 13).every((line) => line.endsWith(',Normal'))).toBe(true);
  });
});

describe('buildFileName', () => {
  it('derives the name from the uploaded file and the export time', () => {
    const date = new Date(2024, 4, 1, 10, 22, 31);
    expect(buildFileName('sales.csv', date)).toBe('sales_anomalies_20240501-102231.csv');
  });

  it('handles an upper-case extension', () => {
    const date = new Date(2024, 11, 31, 23, 59, 59);
    expect(buildFileName('SALES.CSV', date)).toBe('SALES_anomalies_20241231-235959.csv');
  });

  it('falls back to a generic name when the file name is empty', () => {
    const date = new Date(2024, 0, 2, 3, 4, 5);
    expect(buildFileName('', date)).toBe('dataset_anomalies_20240102-030405.csv');
  });
});
