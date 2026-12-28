import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  filterAndSortRows,
  initialState,
  reducer,
  selectMatchingRows,
  selectPageCount,
  selectPageRows,
} from '../../frontend/src/state/reducer';
import type { AppState } from '../../frontend/src/state/types';
import type { DatasetPreview } from '../../frontend/src/api/types';
import { config, dataset, results } from './fixtures';

function datasetWithNumericColumns(count: number): DatasetPreview {
  const columns = Array.from({ length: count }, (_, index) => ({
    index,
    name: `num_${index + 1}`,
    type: 'numeric' as const,
    missing_count: 0,
    sample_values: ['1'],
  }));
  return {
    ...dataset,
    column_count: count,
    columns,
    numeric_columns: columns.map((column) => column.name),
    datetime_columns: [],
  };
}

function readyState(): AppState {
  let state = reducer(initialState, { type: 'config/loaded', config });
  state = reducer(state, { type: 'upload/succeeded', dataset });
  return state;
}

describe('reducer', () => {
  it('starts empty with the documented defaults', () => {
    expect(initialState.phase).toBe('empty');
    expect(initialState.contamination).toBe(0.05);
    expect(initialState.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(initialState.statusFilter).toBe('all');
    expect(initialState.chart).toEqual({
      xColumn: null,
      yColumn: null,
      mode: 'scatter',
      showAnomalies: true,
    });
  });

  it('takes the contamination default from the server configuration', () => {
    const state = reducer(initialState, {
      type: 'config/loaded',
      config: { ...config, contamination: { ...config.contamination, default: 0.1 } },
    });
    expect(state.contamination).toBe(0.1);
  });

  it('moves to uploading and clears the previous analysis', () => {
    const withResults = reducer(readyState(), { type: 'detect/succeeded', results });
    const state = reducer(withResults, { type: 'upload/started', fileName: 'other.csv' });
    expect(state.phase).toBe('uploading');
    expect(state.dataset).toBeNull();
    expect(state.results).toBeNull();
    expect(state.selectedColumns).toEqual([]);
    expect(state.sort).toBeNull();
    expect(state.page).toBe(0);
    expect(state.selectedRowIndex).toBeNull();
    expect(state.error).toBeNull();
    expect(state.uploadProgress).toBe(0);
  });

  it('selects the first 10 numeric columns by default after an upload', () => {
    const state = reducer(
      reducer(initialState, { type: 'config/loaded', config }),
      { type: 'upload/succeeded', dataset: datasetWithNumericColumns(14) },
    );
    expect(state.phase).toBe('ready');
    expect(state.selectedColumns).toHaveLength(10);
    expect(state.selectedColumns[0]).toBe('num_1');
    expect(state.selectedColumns[9]).toBe('num_10');
    expect(state.chart.xColumn).toBe('num_1');
    expect(state.chart.yColumn).toBe('num_2');
    expect(state.chart.mode).toBe('scatter');
  });

  it('selects every numeric column when there are fewer than 10', () => {
    const state = readyState();
    expect(state.selectedColumns).toEqual(['amount', 'quantity']);
    expect(state.chart.xColumn).toBe('amount');
    expect(state.chart.yColumn).toBe('quantity');
  });

  it('uses the single analysed column for both chart axes', () => {
    const state = reducer(readyState(), {
      type: 'detect/succeeded',
      results: { ...results, params: { columns: ['amount'], contamination: 0.05 } },
    });
    expect(state.chart.xColumn).toBe('amount');
    expect(state.chart.yColumn).toBe('amount');
  });

  it('returns to empty with an error when the upload fails', () => {
    const state = reducer(readyState(), {
      type: 'upload/failed',
      code: 'csv_parse_error',
      message: 'No delimiter was found.',
    });
    expect(state.phase).toBe('empty');
    expect(state.dataset).toBeNull();
    expect(state.results).toBeNull();
    expect(state.error).toEqual({
      scope: 'upload',
      code: 'csv_parse_error',
      message: 'No delimiter was found.',
    });
    expect(state.announcement).toBe('No delimiter was found.');
  });

  it('replaces the results and resets the page but keeps the filter and the sort', () => {
    let state = reducer(readyState(), { type: 'detect/succeeded', results });
    state = reducer(state, { type: 'filter/changed', filter: 'anomaly' });
    state = reducer(state, { type: 'sort/changed', key: 'score' });
    state = reducer(state, { type: 'page/changed', page: 2 });
    state = reducer(state, { type: 'row/selected', rowIndex: 3 });

    const next = reducer(state, {
      type: 'detect/succeeded',
      results: { ...results, run_id: 'run-2' },
    });

    expect(next.results?.run_id).toBe('run-2');
    expect(next.page).toBe(0);
    expect(next.selectedRowIndex).toBeNull();
    expect(next.statusFilter).toBe('anomaly');
    expect(next.sort).toEqual({ key: 'score', direction: 'asc' });
  });

  it('toggles the sort direction on the same key and resets it on a new key', () => {
    let state = reducer(readyState(), { type: 'sort/changed', key: 'score' });
    expect(state.sort).toEqual({ key: 'score', direction: 'asc' });
    state = reducer(state, { type: 'sort/changed', key: 'score' });
    expect(state.sort).toEqual({ key: 'score', direction: 'desc' });
    state = reducer(state, { type: 'sort/changed', key: 'amount' });
    expect(state.sort).toEqual({ key: 'amount', direction: 'asc' });
  });

  it('keeps the selected columns in file order when they are toggled', () => {
    let state = readyState();
    state = reducer(state, { type: 'columns/toggled', column: 'quantity' });
    expect(state.selectedColumns).toEqual(['amount']);
    state = reducer(state, { type: 'columns/toggled', column: 'quantity' });
    expect(state.selectedColumns).toEqual(['amount', 'quantity']);
  });

  it('records a detection error without losing the dataset', () => {
    const state = reducer(readyState(), {
      type: 'detect/failed',
      code: 'insufficient_rows',
      message: 'Detection needs at least 10 data rows; this dataset has 4.',
    });
    expect(state.phase).toBe('ready');
    expect(state.dataset).not.toBeNull();
    expect(state.error?.scope).toBe('detect');
  });
});

describe('selectors', () => {
  function stateWithResults(overrides: Partial<AppState> = {}): AppState {
    return {
      ...reducer(readyState(), { type: 'detect/succeeded', results }),
      ...overrides,
    };
  }

  it('filters by status', () => {
    expect(selectMatchingRows(stateWithResults({ statusFilter: 'all' }))).toHaveLength(12);
    expect(selectMatchingRows(stateWithResults({ statusFilter: 'normal' }))).toHaveLength(10);
    expect(selectMatchingRows(stateWithResults({ statusFilter: 'anomaly' }))).toHaveLength(2);
  });

  it('sorts the anomaly score numerically in both directions', () => {
    const asc = selectMatchingRows(
      stateWithResults({ sort: { key: 'score', direction: 'asc' } }),
    );
    expect(asc[0].score).toBe(0.1023);
    expect(asc[asc.length - 1].score).toBe(0.95);

    const desc = selectMatchingRows(
      stateWithResults({ sort: { key: 'score', direction: 'desc' } }),
    );
    expect(desc[0].score).toBe(0.95);
  });

  it('sorts numeric columns numerically, not lexically', () => {
    const rows = selectMatchingRows(
      stateWithResults({ sort: { key: 'quantity', direction: 'asc' } }),
    );
    expect(rows.map((row) => row.values[2])).toEqual([
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
    ]);
  });

  it('sorts datetime columns by parsed date', () => {
    const rows = selectMatchingRows(
      stateWithResults({ sort: { key: 'date', direction: 'desc' } }),
    );
    expect(rows[0].values[0]).toBe('2024-01-12');
  });

  it('sorts text columns with localeCompare', () => {
    const rows = selectMatchingRows(
      stateWithResults({ sort: { key: 'region', direction: 'asc' } }),
    );
    expect(rows[0].values[3]).toBe('east');
  });

  it('sorts missing values last in both directions', () => {
    const asc = selectMatchingRows(
      stateWithResults({ sort: { key: 'amount', direction: 'asc' } }),
    );
    expect(asc[asc.length - 1].values[1]).toBeNull();

    const desc = selectMatchingRows(
      stateWithResults({ sort: { key: 'amount', direction: 'desc' } }),
    );
    expect(desc[desc.length - 1].values[1]).toBeNull();
  });

  it('pages the matching rows', () => {
    const state = stateWithResults({ pageSize: 5, page: 1 });
    expect(selectPageCount(state)).toBe(3);
    expect(selectPageRows(state)).toHaveLength(5);
    expect(selectPageRows(state)[0].row_index).toBe(5);
  });

  it('never reports fewer than one page', () => {
    const state = stateWithResults({ statusFilter: 'anomaly', pageSize: 50 });
    expect(selectPageCount(state)).toBe(1);
  });

  it('returns no rows when there are no results', () => {
    expect(filterAndSortRows([], [], 'all', null)).toEqual([]);
    expect(selectMatchingRows(initialState)).toEqual([]);
  });
});
