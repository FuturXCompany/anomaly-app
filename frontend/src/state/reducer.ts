import type { DetectColumn, DetectRow, DetectionResult, DatasetPreview } from '../api/types';
import { formatCount } from '../lib/format';
import type { Action, AppState, ChartState, SortState, StatusFilter } from './types';

export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [25, 50, 100, 250];
export const DEFAULT_CONTAMINATION = 0.05;
export const DEFAULT_MAX_SELECTED_COLUMNS = 10;

export const EMPTY_CHART: ChartState = {
  xColumn: null,
  yColumn: null,
  mode: 'scatter',
  showAnomalies: true,
};

export const initialState: AppState = {
  phase: 'empty',
  config: null,
  dataset: null,
  selectedColumns: [],
  contamination: DEFAULT_CONTAMINATION,
  results: null,
  statusFilter: 'all',
  sort: null,
  page: 0,
  pageSize: DEFAULT_PAGE_SIZE,
  selectedRowIndex: null,
  chart: { ...EMPTY_CHART },
  uploadProgress: null,
  error: null,
  announcement: '',
};

/** The first two analysed columns, or the first column twice when only one is analysed. */
function defaultChartColumns(columns: string[]): [string | null, string | null] {
  if (columns.length === 0) return [null, null];
  if (columns.length === 1) return [columns[0], columns[0]];
  return [columns[0], columns[1]];
}

function uploadAnnouncement(dataset: DatasetPreview): string {
  const parts = [
    `Uploaded ${dataset.file_name}: ${formatCount(dataset.row_count)} rows and ` +
      `${formatCount(dataset.column_count)} columns.`,
  ];
  if (dataset.numeric_columns.length === 0) {
    parts.push('No column in this file is numeric, so detection cannot run.');
  } else {
    parts.push(
      `${formatCount(dataset.numeric_columns.length)} numeric columns are available for analysis.`,
    );
  }
  if (dataset.warnings.length > 0) {
    parts.push(`${formatCount(dataset.warnings.length)} warnings were reported.`);
  }
  return parts.join(' ');
}

function detectionAnnouncement(results: DetectionResult): string {
  const { rows_analysed, anomaly_count, anomaly_percentage } = results.summary;
  return (
    `Detection finished: ${formatCount(anomaly_count)} of ${formatCount(rows_analysed)} rows ` +
    `were flagged as anomalies (${anomaly_percentage.toFixed(2)}%).`
  );
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'config/loaded':
      return {
        ...state,
        config: action.config,
        contamination: state.dataset ? state.contamination : action.config.contamination.default,
      };

    case 'config/failed':
      return {
        ...state,
        error: { scope: 'global', code: 'config_unavailable', message: action.message },
        announcement: action.message,
      };

    case 'upload/started':
      return {
        ...state,
        phase: 'uploading',
        dataset: null,
        results: null,
        selectedColumns: [],
        statusFilter: 'all',
        sort: null,
        page: 0,
        selectedRowIndex: null,
        chart: { ...EMPTY_CHART },
        uploadProgress: 0,
        error: null,
        announcement: `Uploading ${action.fileName}.`,
      };

    case 'upload/progress':
      return { ...state, uploadProgress: action.progress };

    case 'upload/succeeded': {
      const dataset = action.dataset;
      const maxDefault =
        state.config?.max_default_selected_columns ?? DEFAULT_MAX_SELECTED_COLUMNS;
      const selectedColumns = dataset.numeric_columns.slice(0, maxDefault);
      const [xColumn, yColumn] = defaultChartColumns(selectedColumns);
      return {
        ...state,
        phase: 'ready',
        dataset,
        selectedColumns,
        results: null,
        statusFilter: 'all',
        sort: null,
        page: 0,
        selectedRowIndex: null,
        chart: { xColumn, yColumn, mode: 'scatter', showAnomalies: true },
        uploadProgress: null,
        error: null,
        announcement: uploadAnnouncement(dataset),
      };
    }

    case 'upload/failed':
      return {
        ...state,
        phase: 'empty',
        dataset: null,
        results: null,
        selectedColumns: [],
        statusFilter: 'all',
        sort: null,
        page: 0,
        selectedRowIndex: null,
        chart: { ...EMPTY_CHART },
        uploadProgress: null,
        error: { scope: 'upload', code: action.code, message: action.message },
        announcement: action.message,
      };

    case 'columns/toggled': {
      const next = state.selectedColumns.includes(action.column)
        ? state.selectedColumns.filter((name) => name !== action.column)
        : [...state.selectedColumns, action.column];
      const order = state.dataset ? state.dataset.columns.map((column) => column.name) : [];
      const selectedColumns = [...next].sort((a, b) => order.indexOf(a) - order.indexOf(b));
      return { ...state, selectedColumns };
    }

    case 'contamination/changed':
      return { ...state, contamination: action.value };

    case 'detect/started':
      return { ...state, phase: 'detecting', error: null, announcement: 'Running detection.' };

    case 'detect/succeeded': {
      const results = action.results;
      const [xColumn, yColumn] = defaultChartColumns(results.params.columns);
      return {
        ...state,
        phase: 'ready',
        results,
        page: 0,
        selectedRowIndex: null,
        chart: { ...state.chart, xColumn, yColumn },
        error: null,
        announcement: detectionAnnouncement(results),
      };
    }

    case 'detect/failed':
      return {
        ...state,
        phase: 'ready',
        error: { scope: 'detect', code: action.code, message: action.message },
        announcement: action.message,
      };

    case 'filter/changed':
      return { ...state, statusFilter: action.filter, page: 0 };

    case 'sort/changed': {
      const current = state.sort;
      const direction: 'asc' | 'desc' =
        current && current.key === action.key && current.direction === 'asc' ? 'desc' : 'asc';
      return { ...state, sort: { key: action.key, direction }, page: 0 };
    }

    case 'page/changed':
      return { ...state, page: Math.max(0, action.page) };

    case 'pageSize/changed':
      return { ...state, pageSize: action.pageSize, page: 0 };

    case 'row/selected':
      return { ...state, selectedRowIndex: action.rowIndex };

    case 'chart/changed':
      return { ...state, chart: { ...state.chart, ...action.patch } };

    case 'error/cleared':
      return { ...state, error: null };

    case 'announce':
      return { ...state, announcement: action.message };

    default:
      return state;
  }
}

function isMissing(value: string | number | null | undefined): boolean {
  return value === null || value === undefined || value === '';
}

/**
 * Filters by status and sorts the rows. Numeric columns and the anomaly score
 * sort numerically, datetime columns by parsed date and text columns with
 * `localeCompare`. Missing values sort last in both directions.
 */
export function filterAndSortRows(
  rows: DetectRow[],
  columns: DetectColumn[],
  statusFilter: StatusFilter,
  sort: SortState | null,
): DetectRow[] {
  const filtered = rows.filter((row) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'normal') return row.status === 'Normal';
    return row.status === 'Anomaly';
  });

  if (!sort) return filtered;

  const direction = sort.direction === 'asc' ? 1 : -1;
  const columnIndex = sort.key === 'score' ? -1 : columns.findIndex((c) => c.name === sort.key);
  const columnType = columnIndex >= 0 ? columns[columnIndex].type : 'numeric';

  const valueOf = (row: DetectRow): string | number | null => {
    if (sort.key === 'score') return row.score;
    if (columnIndex < 0) return null;
    return row.values[columnIndex] ?? null;
  };

  const compare = (a: DetectRow, b: DetectRow): number => {
    const av = valueOf(a);
    const bv = valueOf(b);
    const aMissing = isMissing(av);
    const bMissing = isMissing(bv);
    if (aMissing && bMissing) return 0;
    if (aMissing) return 1;
    if (bMissing) return -1;

    if (sort.key === 'score' || columnType === 'numeric') {
      const an = Number(av);
      const bn = Number(bv);
      const aOk = Number.isFinite(an);
      const bOk = Number.isFinite(bn);
      if (!aOk && !bOk) return 0;
      if (!aOk) return 1;
      if (!bOk) return -1;
      return direction * (an - bn);
    }

    if (columnType === 'datetime') {
      const at = Date.parse(String(av));
      const bt = Date.parse(String(bv));
      const aOk = Number.isFinite(at);
      const bOk = Number.isFinite(bt);
      if (!aOk && !bOk) return 0;
      if (!aOk) return 1;
      if (!bOk) return -1;
      return direction * (at - bt);
    }

    return direction * String(av).localeCompare(String(bv));
  };

  return [...filtered].sort(compare);
}

/** Every row that matches the current filter, in the current sort order. */
export function selectMatchingRows(state: AppState): DetectRow[] {
  if (!state.results) return [];
  return filterAndSortRows(
    state.results.rows,
    state.results.columns,
    state.statusFilter,
    state.sort,
  );
}

/** The rows of the current page. */
export function selectPageRows(state: AppState): DetectRow[] {
  const rows = selectMatchingRows(state);
  const start = state.page * state.pageSize;
  return rows.slice(start, start + state.pageSize);
}

/** The number of pages for the current filter, never less than one. */
export function selectPageCount(state: AppState): number {
  const total = selectMatchingRows(state).length;
  return Math.max(1, Math.ceil(total / state.pageSize));
}
