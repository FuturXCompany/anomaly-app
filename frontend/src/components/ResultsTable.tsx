import { useMemo } from 'react';
import type { DetectionResult, DetectRow } from '../api/types';
import type { SortState, StatusFilter } from '../state/types';
import { PAGE_SIZES, filterAndSortRows } from '../state/reducer';
import { formatCount, formatScore } from '../lib/format';

interface ResultsTableProps {
  results: DetectionResult | null;
  statusFilter: StatusFilter;
  sort: SortState | null;
  page: number;
  pageSize: number;
  selectedRowIndex: number | null;
  onFilterChange: (filter: StatusFilter) => void;
  onSortChange: (key: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onSelectRow: (rowIndex: number) => void;
}

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'normal', label: 'Normal only' },
  { value: 'anomaly', label: 'Anomaly only' },
];

/** The filterable, sortable and paginated results table. */
export function ResultsTable({
  results,
  statusFilter,
  sort,
  page,
  pageSize,
  selectedRowIndex,
  onFilterChange,
  onSortChange,
  onPageChange,
  onPageSizeChange,
  onSelectRow,
}: ResultsTableProps) {
  const matching = useMemo<DetectRow[]>(() => {
    if (!results) return [];
    return filterAndSortRows(results.rows, results.columns, statusFilter, sort);
  }, [results, statusFilter, sort]);

  if (!results) {
    return (
      <section className="panel" aria-labelledby="table-heading">
        <h2 id="table-heading">6. Results</h2>
        <p className="empty-state">Run detection to see results.</p>
      </section>
    );
  }

  const decimals = results.summary.score_decimals ?? 4;
  const pageCount = Math.max(1, Math.ceil(matching.length / pageSize));
  const safePage = Math.min(Math.max(page, 0), pageCount - 1);
  const start = safePage * pageSize;
  const pageRows = matching.slice(start, start + pageSize);
  const first = matching.length === 0 ? 0 : start + 1;
  const last = start + pageRows.length;
  const caption =
    `Showing ${formatCount(first)}\u2013${formatCount(last)} of ` +
    `${formatCount(matching.length)} matching rows (${formatCount(results.rows.length)} total)`;

  const sortHeader = (key: string, label: string) => {
    const active = sort !== null && sort.key === key;
    const direction = sort?.direction;
    const ariaSort = active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none';
    return (
      <th key={key} scope="col" aria-sort={ariaSort}>
        <button type="button" className="sort-button" onClick={() => onSortChange(key)}>
          {label}
          <span aria-hidden="true">
            {active ? (direction === 'asc' ? ' \u25b2' : ' \u25bc') : ' \u2195'}
          </span>
        </button>
      </th>
    );
  };

  return (
    <section className="panel" aria-labelledby="table-heading">
      <h2 id="table-heading">6. Results</h2>

      <fieldset className="filter-group">
        <legend>Filter by status</legend>
        {FILTERS.map((filter) => (
          <label key={filter.value}>
            <input
              type="radio"
              name="status-filter"
              value={filter.value}
              checked={statusFilter === filter.value}
              onChange={() => onFilterChange(filter.value)}
            />{' '}
            {filter.label}
          </label>
        ))}
      </fieldset>

      <div className="table-scroll">
        {/*
          The rows are selectable, so the table is exposed as a grid: `aria-selected`
          is supported on a row inside a grid, not on a plain table row. The caption
          names the grid and the header cells keep their columnheader role.
        */}
        <table className="data-table results-table" role="grid">
          <caption>{caption}</caption>
          <thead>
            <tr>
              {results.columns.map((column) => sortHeader(column.name, column.name))}
              {sortHeader('score', 'Anomaly Score')}
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const selected = selectedRowIndex === row.row_index;
              return (
                <tr
                  key={row.row_index}
                  className={selected ? 'result-row selected' : 'result-row'}
                  tabIndex={0}
                  aria-selected={selected}
                  onClick={() => onSelectRow(row.row_index)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelectRow(row.row_index);
                    }
                  }}
                >
                  {results.columns.map((column, index) => (
                    <td key={column.name}>{row.values[index] ?? ''}</td>
                  ))}
                  <td className="score-cell">{formatScore(row.score, decimals)}</td>
                  <td>
                    <span className={`status status-${row.status.toLowerCase()}`}>
                      <span aria-hidden="true">
                        {row.status === 'Anomaly' ? '\u25c6' : '\u25cf'}
                      </span>{' '}
                      {row.status}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {matching.length === 0 && <p className="empty-state">No rows match this filter.</p>}

      <div className="pagination">
        <button
          type="button"
          className="button secondary"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 0}
        >
          Previous
        </button>
        <span>
          Page {safePage + 1} of {pageCount}
        </span>
        <button
          type="button"
          className="button secondary"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= pageCount - 1}
        >
          Next
        </button>
        <label htmlFor="page-size">Rows per page</label>
        <select
          id="page-size"
          value={pageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
