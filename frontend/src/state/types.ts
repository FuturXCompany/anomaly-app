import type { AppConfig, DatasetPreview, DetectionResult } from '../api/types';

export type Phase = 'empty' | 'uploading' | 'ready' | 'detecting';

export type StatusFilter = 'all' | 'normal' | 'anomaly';

export type ChartMode = 'scatter' | 'timeseries';

export type ErrorScope = 'upload' | 'detect' | 'global';

export interface SortState {
  /** A column name from `results.columns`, or `score` for the anomaly score. */
  key: string;
  direction: 'asc' | 'desc';
}

export interface ChartState {
  xColumn: string | null;
  yColumn: string | null;
  mode: ChartMode;
  showAnomalies: boolean;
}

export interface AppError {
  scope: ErrorScope;
  code: string;
  message: string;
}

export interface AppState {
  phase: Phase;
  config: AppConfig | null;
  dataset: DatasetPreview | null;
  selectedColumns: string[];
  contamination: number;
  results: DetectionResult | null;
  statusFilter: StatusFilter;
  sort: SortState | null;
  page: number;
  pageSize: number;
  selectedRowIndex: number | null;
  chart: ChartState;
  uploadProgress: number | null;
  error: AppError | null;
  announcement: string;
}

export type Action =
  | { type: 'config/loaded'; config: AppConfig }
  | { type: 'config/failed'; message: string }
  | { type: 'upload/started'; fileName: string }
  | { type: 'upload/progress'; progress: number }
  | { type: 'upload/succeeded'; dataset: DatasetPreview }
  | { type: 'upload/failed'; code: string; message: string }
  | { type: 'columns/toggled'; column: string }
  | { type: 'contamination/changed'; value: number }
  | { type: 'detect/started' }
  | { type: 'detect/succeeded'; results: DetectionResult }
  | { type: 'detect/failed'; code: string; message: string }
  | { type: 'filter/changed'; filter: StatusFilter }
  | { type: 'sort/changed'; key: string }
  | { type: 'page/changed'; page: number }
  | { type: 'pageSize/changed'; pageSize: number }
  | { type: 'row/selected'; rowIndex: number | null }
  | { type: 'chart/changed'; patch: Partial<ChartState> }
  | { type: 'error/cleared' }
  | { type: 'announce'; message: string };
