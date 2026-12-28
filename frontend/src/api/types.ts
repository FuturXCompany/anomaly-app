// TypeScript mirror of the JSON API contract documented in docs/architecture.md.

export type ColumnType = 'numeric' | 'datetime' | 'text';

export type RowStatus = 'Normal' | 'Anomaly';

export interface ContaminationConfig {
  default: number;
  min: number;
  max: number;
  step: number;
}

export interface AppConfig {
  max_file_size_bytes: number;
  max_rows: number;
  max_columns: number;
  max_detect_cells: number;
  max_default_selected_columns: number;
  accepted_extensions: string[];
  sample_rows: number;
  score_decimals: number;
  contamination: ContaminationConfig;
  min_rows_for_detection: number;
}

export interface ColumnPreview {
  index: number;
  name: string;
  type: ColumnType;
  missing_count: number;
  sample_values: string[];
}

export interface SampleRow {
  row_index: number;
  values: (string | null)[];
}

export interface DatasetWarning {
  code: string;
  message: string;
  count: number;
  columns?: string[];
  row_indexes?: number[];
}

export interface DatasetLimits {
  max_file_size_bytes: number;
  max_rows: number;
  max_columns: number;
}

export interface DatasetPreview {
  dataset_id: string;
  file_name: string;
  size_bytes: number;
  encoding: string;
  delimiter: string;
  row_count: number;
  column_count: number;
  columns: ColumnPreview[];
  numeric_columns: string[];
  datetime_columns: string[];
  sample_rows: SampleRow[];
  warnings: DatasetWarning[];
  limits: DatasetLimits;
}

export interface DetectRequest {
  dataset_id: string;
  columns: string[];
  contamination: number;
}

export interface DetectParams {
  columns: string[];
  contamination: number;
}

export interface DetectModel {
  name: string;
  n_estimators: number;
  random_state: number;
  contamination: number;
  scaler: string;
  imputation: string;
}

export interface DetectSummary {
  rows_analysed: number;
  anomaly_count: number;
  anomaly_percentage: number;
  threshold_score: number | null;
  score_decimals: number;
}

export interface DetectColumn {
  index: number;
  name: string;
  type: ColumnType;
}

export interface DetectRow {
  row_index: number;
  values: (string | null)[];
  score: number;
  status: RowStatus;
}

export interface DetectionResult {
  run_id: string;
  dataset_id: string;
  created_at: string;
  params: DetectParams;
  model: DetectModel;
  summary: DetectSummary;
  columns: DetectColumn[];
  rows: DetectRow[];
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}
