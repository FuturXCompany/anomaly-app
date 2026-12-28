import { fireEvent, render, screen } from '@testing-library/react';
import { ResultsTable } from '../../frontend/src/components/ResultsTable';
import type { DetectionResult } from '../../frontend/src/api/types';
import type { SortState, StatusFilter } from '../../frontend/src/state/types';
import { manyResults, results } from './fixtures';

interface Options {
  results?: DetectionResult | null;
  statusFilter?: StatusFilter;
  sort?: SortState | null;
  page?: number;
  pageSize?: number;
  selectedRowIndex?: number | null;
}

function renderTable(options: Options = {}) {
  const handlers = {
    onFilterChange: vi.fn(),
    onSortChange: vi.fn(),
    onPageChange: vi.fn(),
    onPageSizeChange: vi.fn(),
    onSelectRow: vi.fn(),
  };
  const utils = render(
    <ResultsTable
      results={options.results === undefined ? results : options.results}
      statusFilter={options.statusFilter ?? 'all'}
      sort={options.sort ?? null}
      page={options.page ?? 0}
      pageSize={options.pageSize ?? 50}
      selectedRowIndex={options.selectedRowIndex ?? null}
      {...handlers}
    />,
  );
  return { ...handlers, ...utils };
}

describe('ResultsTable', () => {
  it('shows an empty state before any detection run', () => {
    renderTable({ results: null });
    expect(screen.getByText('Run detection to see results.')).toBeInTheDocument();
  });

  it('shows the original columns plus Anomaly Score and Status', () => {
    renderTable();
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent ?? '');
    expect(headers[0]).toContain('date');
    expect(headers[1]).toContain('amount');
    expect(headers[2]).toContain('quantity');
    expect(headers[3]).toContain('region');
    expect(headers[4]).toContain('notes');
    expect(headers[5]).toContain('Anomaly Score');
    expect(headers[6]).toBe('Status');
  });

  it('reports how many rows match the current filter', () => {
    renderTable();
    expect(
      screen.getByText('Showing 1\u201312 of 12 matching rows (12 total)'),
    ).toBeInTheDocument();
  });

  it('reports the matching count for a filtered view', () => {
    renderTable({ statusFilter: 'anomaly' });
    expect(screen.getByText('Showing 1\u20132 of 2 matching rows (12 total)')).toBeInTheDocument();
  });

  it('renders the score with 4 decimals', () => {
    const { container } = renderTable();
    const scores = Array.from(container.querySelectorAll('.score-cell')).map(
      (cell) => cell.textContent,
    );
    expect(scores[0]).toBe('0.1023');
    expect(scores[1]).toBe('0.9123');
    expect(scores[2]).toBe('0.2000');
  });

  it('renders the status as text plus a shape glyph', () => {
    const { container } = renderTable();
    const anomalies = container.querySelectorAll('.status-anomaly');
    const normals = container.querySelectorAll('.status-normal');
    expect(anomalies).toHaveLength(2);
    expect(normals).toHaveLength(10);
    expect(anomalies[0].textContent).toContain('\u25c6');
    expect(anomalies[0].textContent).toContain('Anomaly');
    expect(normals[0].textContent).toContain('\u25cf');
    expect(normals[0].textContent).toContain('Normal');
  });

  it('offers the three status filters', () => {
    const { onFilterChange } = renderTable();
    expect(screen.getByLabelText('All')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Anomaly only'));
    expect(onFilterChange).toHaveBeenCalledWith('anomaly');
    fireEvent.click(screen.getByLabelText('Normal only'));
    expect(onFilterChange).toHaveBeenCalledWith('normal');
  });

  it('sorts when a header is clicked', () => {
    const { onSortChange } = renderTable();
    fireEvent.click(screen.getByRole('button', { name: /Anomaly Score/ }));
    expect(onSortChange).toHaveBeenCalledWith('score');
    fireEvent.click(screen.getByRole('button', { name: /amount/ }));
    expect(onSortChange).toHaveBeenCalledWith('amount');
  });

  it('marks the active sort column with aria-sort', () => {
    renderTable({ sort: { key: 'score', direction: 'desc' } });
    const headers = screen.getAllByRole('columnheader');
    const scoreHeader = headers.find((header) => header.textContent?.includes('Anomaly Score'));
    expect(scoreHeader).toHaveAttribute('aria-sort', 'descending');
    const dateHeader = headers.find((header) => header.textContent?.includes('date'));
    expect(dateHeader).toHaveAttribute('aria-sort', 'none');
  });

  it('pages a large result set', () => {
    const { onPageChange } = renderTable({ results: manyResults, pageSize: 25 });
    expect(screen.getByText('Showing 1\u201325 of 60 matching rows (60 total)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it('shows the last page of a large result set', () => {
    renderTable({ results: manyResults, pageSize: 25, page: 2 });
    expect(screen.getByText('Showing 51\u201360 of 60 matching rows (60 total)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('changes the page size', () => {
    const { onPageSizeChange } = renderTable();
    fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '100' } });
    expect(onPageSizeChange).toHaveBeenCalledWith(100);
  });

  it('selects a row on click and on Enter', () => {
    const { onSelectRow, container } = renderTable();
    const rows = container.querySelectorAll('tbody tr');
    fireEvent.click(rows[1]);
    expect(onSelectRow).toHaveBeenCalledWith(1);
    fireEvent.keyDown(rows[2], { key: 'Enter' });
    expect(onSelectRow).toHaveBeenCalledWith(2);
  });

  it('marks the selected row with aria-selected', () => {
    const { container } = renderTable({ selectedRowIndex: 1 });
    const rows = container.querySelectorAll('tbody tr');
    expect(rows[1]).toHaveAttribute('aria-selected', 'true');
    expect(rows[0]).toHaveAttribute('aria-selected', 'false');
    expect(rows[1]).toHaveAttribute('tabindex', '0');
  });

  it('exposes the table as a grid, where a row may carry aria-selected', () => {
    const { container } = renderTable({ selectedRowIndex: 1 });
    const grid = screen.getByRole('grid');
    expect(grid.tagName).toBe('TABLE');
    expect(grid.querySelector('caption')).toHaveTextContent(
      'Showing 1\u201312 of 12 matching rows (12 total)',
    );
    // The header cells keep their columnheader role inside the grid.
    expect(screen.getAllByRole('columnheader')).toHaveLength(7);
    const rows = container.querySelectorAll('tbody tr');
    expect(rows[1]).toHaveAttribute('aria-selected', 'true');
  });
});
