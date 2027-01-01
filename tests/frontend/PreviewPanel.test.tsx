import { render, screen } from '@testing-library/react';
import { PreviewPanel } from '../../frontend/src/components/PreviewPanel';
import type { DatasetPreview } from '../../frontend/src/api/types';

/**
 * A dataset whose column names keep the spaces, punctuation and non-ASCII
 * characters of the file, with five sample rows and two warnings.
 */
const previewDataset: DatasetPreview = {
  dataset_id: 'ds-preview',
  file_name: 'ventes 2024.csv',
  size_bytes: 2048,
  encoding: 'utf-8-sig',
  delimiter: ';',
  row_count: 1200,
  column_count: 5,
  columns: [
    {
      index: 0,
      name: 'Date de vente',
      type: 'datetime',
      missing_count: 0,
      sample_values: ['2024-01-01'],
    },
    {
      index: 1,
      name: 'Montant (\u20ac)',
      type: 'numeric',
      missing_count: 3,
      sample_values: ['12.5'],
    },
    { index: 2, name: 'Quantit\u00e9', type: 'numeric', missing_count: 0, sample_values: ['3'] },
    { index: 3, name: 'R\u00e9gion', type: 'text', missing_count: 2, sample_values: ['nord'] },
    {
      index: 4,
      name: 'Notes  internes',
      type: 'text',
      missing_count: 0,
      sample_values: ['cadeau'],
    },
  ],
  numeric_columns: ['Montant (\u20ac)', 'Quantit\u00e9'],
  datetime_columns: ['Date de vente'],
  sample_rows: [
    { row_index: 0, values: ['2024-01-01', '12.5', '3', 'nord', 'cadeau'] },
    { row_index: 1, values: ['2024-01-02', null, '7', 'sud', 'palette'] },
    { row_index: 2, values: ['2024-01-03', '8.0', '2', 'nord', 'cadeau'] },
    { row_index: 3, values: ['2024-01-04', '15.0', '4', 'est', null] },
    { row_index: 4, values: ['2024-01-05', '9.5', '5', 'ouest', 'cadeau'] },
  ],
  warnings: [
    {
      code: 'missing_values',
      message:
        '5 values are missing in 2 columns (Montant (\u20ac), R\u00e9gion); missing numeric values are ' +
        'imputed with the column median when detection runs.',
      count: 5,
      columns: ['Montant (\u20ac)', 'R\u00e9gion'],
    },
    {
      code: 'repaired_rows',
      message:
        '2 rows had a different number of fields than the header and were repaired ' +
        '(row 17: 1 field added, row 42: 1 field dropped).',
      count: 2,
      row_indexes: [17, 42],
    },
  ],
  limits: { max_file_size_bytes: 10485760, max_rows: 50000, max_columns: 200 },
};

const COLUMN_NAMES = [
  'Date de vente',
  'Montant (\u20ac)',
  'Quantit\u00e9',
  'R\u00e9gion',
  'Notes  internes',
];

function renderPanel(dataset: DatasetPreview = previewDataset) {
  return render(<PreviewPanel dataset={dataset} />);
}

describe('PreviewPanel', () => {
  it('reports the row and column counts read from the file', () => {
    const { container } = renderPanel();
    const summary = container.querySelector('.preview-summary');
    expect(summary).toHaveTextContent(
      '1,200 data rows and 5 columns read from ventes 2024.csv ' +
        '(2.0 KiB, encoding utf-8-sig, delimiter semicolon).',
    );
  });

  it('lists every column in file order with its type badge and missing count', () => {
    const { container } = renderPanel();
    const items = Array.from(container.querySelectorAll('.column-item'));
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.querySelector('.column-name')?.textContent)).toEqual(
      COLUMN_NAMES,
    );
    expect(items.map((item) => item.querySelector('.badge')?.textContent)).toEqual([
      'datetime',
      'numeric',
      'numeric',
      'text',
      'text',
    ]);
    expect(items.map((item) => item.querySelector('.column-missing')?.textContent)).toEqual([
      '0 missing',
      '3 missing',
      '0 missing',
      '2 missing',
      '0 missing',
    ]);
  });

  it('keeps column names exactly as they appear in the file', () => {
    const { container } = renderPanel();
    const names = Array.from(container.querySelectorAll('.column-name')).map(
      (name) => name.textContent,
    );
    // Spaces, punctuation, non-ASCII characters and a double space are preserved.
    expect(names).toContain('Montant (\u20ac)');
    expect(names).toContain('Quantit\u00e9');
    expect(names).toContain('R\u00e9gion');
    expect(names).toContain('Notes  internes');
    expect(names[4]).toBe('Notes  internes');
  });

  it('renders the sample rows under a header per column', () => {
    const { container } = renderPanel();
    const table = container.querySelector('table.data-table');
    expect(table).not.toBeNull();
    const headers = Array.from(table?.querySelectorAll('thead th') ?? []).map(
      (header) => header.textContent,
    );
    expect(headers).toEqual(COLUMN_NAMES);

    const rows = Array.from(table?.querySelectorAll('tbody tr') ?? []);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.querySelectorAll('td')).toHaveLength(5);
    }
    expect(Array.from(rows[0].querySelectorAll('td')).map((cell) => cell.textContent)).toEqual([
      '2024-01-01',
      '12.5',
      '3',
      'nord',
      'cadeau',
    ]);
  });

  it('shows a missing value in a sample row as an em dash', () => {
    const { container } = renderPanel();
    const rows = Array.from(container.querySelectorAll('tbody tr'));
    expect(Array.from(rows[1].querySelectorAll('td')).map((cell) => cell.textContent)).toEqual([
      '2024-01-02',
      '\u2014',
      '7',
      'sud',
      'palette',
    ]);
  });

  it('captions the sample table with how many rows it shows', () => {
    const { container } = renderPanel();
    expect(container.querySelector('caption')).toHaveTextContent('First 5 of 1,200 rows');
  });

  it('shows every warning message the server reported', () => {
    const { container } = renderPanel();
    const warnings = Array.from(container.querySelectorAll('.warning-list li')).map(
      (item) => item.textContent,
    );
    expect(warnings).toEqual(previewDataset.warnings.map((warning) => warning.message));
    expect(warnings[0]).toContain('5 values are missing in 2 columns');
    expect(warnings[1]).toContain('2 rows had a different number of fields');
  });

  it('explains when no column is numeric', () => {
    const noNumeric: DatasetPreview = {
      ...previewDataset,
      columns: previewDataset.columns.map((column) => ({ ...column, type: 'text' as const })),
      numeric_columns: [],
      datetime_columns: [],
    };
    renderPanel(noNumeric);
    expect(
      screen.getByText(
        'No column in this file is numeric, so detection cannot run. Upload a file with at ' +
          'least one numeric column to analyse.',
      ),
    ).toBeInTheDocument();
  });

  it('does not show the no-numeric notice when a numeric column exists', () => {
    renderPanel();
    expect(screen.queryByText(/No column in this file is numeric/)).not.toBeInTheDocument();
  });
});
