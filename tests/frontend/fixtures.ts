import type {
  AppConfig,
  DatasetPreview,
  DetectionResult,
  DetectRow,
} from '../../frontend/src/api/types';

export const config: AppConfig = {
  max_file_size_bytes: 10485760,
  max_rows: 50000,
  max_columns: 200,
  max_detect_cells: 1000000,
  max_default_selected_columns: 10,
  accepted_extensions: ['.csv'],
  sample_rows: 5,
  score_decimals: 4,
  contamination: { default: 0.05, min: 0.001, max: 0.5, step: 0.001 },
  min_rows_for_detection: 10,
};

export const dataset: DatasetPreview = {
  dataset_id: 'ds-1',
  file_name: 'sales.csv',
  size_bytes: 48213,
  encoding: 'utf-8-sig',
  delimiter: ',',
  row_count: 12,
  column_count: 5,
  columns: [
    { index: 0, name: 'date', type: 'datetime', missing_count: 0, sample_values: ['2024-01-01'] },
    { index: 1, name: 'amount', type: 'numeric', missing_count: 1, sample_values: ['12.5'] },
    { index: 2, name: 'quantity', type: 'numeric', missing_count: 0, sample_values: ['3'] },
    { index: 3, name: 'region', type: 'text', missing_count: 0, sample_values: ['north'] },
    { index: 4, name: 'notes', type: 'text', missing_count: 0, sample_values: ['gift wrap'] },
  ],
  numeric_columns: ['amount', 'quantity'],
  datetime_columns: ['date'],
  sample_rows: [
    { row_index: 0, values: ['2024-01-01', '12.5', '3', 'north', 'gift wrap'] },
    { row_index: 1, values: ['2024-01-02', null, '7', 'south', 'pallet'] },
  ],
  warnings: [
    {
      code: 'missing_values',
      message:
        '1 value is missing in 1 column (amount); it is imputed with the column median when detection runs.',
      count: 1,
      columns: ['amount'],
    },
  ],
  limits: { max_file_size_bytes: 10485760, max_rows: 50000, max_columns: 200 },
};

const RAW_ROWS: (string | null)[][] = [
  ['2024-01-01', '12.5', '3', 'north', 'gift wrap'],
  ['2024-01-02', null, '7', 'south', 'pallet'],
  ['2024-01-03', '8.0', '2', 'north', 'gift wrap'],
  ['2024-01-04', '15.0', '4', 'east', 'pallet'],
  ['2024-01-05', '9.5', '5', 'west', 'gift wrap'],
  ['2024-01-06', '11.0', '6', 'north', 'pallet'],
  ['2024-01-07', '13.0', '8', 'south', 'gift wrap'],
  ['2024-01-08', '14.0', '9', 'east', 'pallet'],
  ['2024-01-09', '16.0', '10', 'west', 'gift wrap'],
  ['2024-01-10', '17.0', '11', 'north', 'pallet'],
  ['2024-01-11', '18.0', '12', 'south', 'gift wrap'],
  ['2024-01-12', '19.0', '13', 'east', 'pallet'],
];

const SCORES = [
  0.1023, 0.9123, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95,
];

const STATUSES: ('Normal' | 'Anomaly')[] = [
  'Normal',
  'Anomaly',
  'Normal',
  'Normal',
  'Normal',
  'Normal',
  'Normal',
  'Normal',
  'Normal',
  'Normal',
  'Normal',
  'Anomaly',
];

export const results: DetectionResult = {
  run_id: 'run-1',
  dataset_id: 'ds-1',
  created_at: '2024-05-01T10:22:31Z',
  params: { columns: ['amount', 'quantity'], contamination: 0.05 },
  model: {
    name: 'IsolationForest',
    n_estimators: 200,
    random_state: 42,
    contamination: 0.05,
    scaler: 'StandardScaler',
    imputation: 'median',
  },
  summary: {
    rows_analysed: 12,
    anomaly_count: 2,
    anomaly_percentage: 16.67,
    threshold_score: 0.9123,
    score_decimals: 4,
  },
  columns: [
    { index: 0, name: 'date', type: 'datetime' },
    { index: 1, name: 'amount', type: 'numeric' },
    { index: 2, name: 'quantity', type: 'numeric' },
    { index: 3, name: 'region', type: 'text' },
    { index: 4, name: 'notes', type: 'text' },
  ],
  rows: RAW_ROWS.map((values, index) => ({
    row_index: index,
    values,
    score: SCORES[index],
    status: STATUSES[index],
  })),
};

/** A 60-row result set, used for the pagination tests. */
export const manyResults: DetectionResult = {
  ...results,
  run_id: 'run-many',
  summary: {
    rows_analysed: 60,
    anomaly_count: 6,
    anomaly_percentage: 10,
    threshold_score: 0.9,
    score_decimals: 4,
  },
  rows: Array.from({ length: 60 }, (_, index): DetectRow => {
    const anomaly = index % 10 === 0;
    return {
      row_index: index,
      values: [
        `2024-02-${String((index % 28) + 1).padStart(2, '0')}`,
        String(10 + index),
        String(index % 7),
        index % 2 === 0 ? 'north' : 'south',
        'note',
      ],
      score: anomaly ? 0.95 : Number((index / 100).toFixed(4)),
      status: anomaly ? 'Anomaly' : 'Normal',
    };
  }),
};

/** A result set with more than 20 original columns, for the tooltip truncation test. */
export function wideResults(columnCount: number): DetectionResult {
  const columns = Array.from({ length: columnCount }, (_, index) => ({
    index,
    name: `col_${index + 1}`,
    type: (index < 3 ? 'numeric' : 'text') as 'numeric' | 'text',
  }));
  return {
    ...results,
    run_id: 'run-wide',
    params: { columns: ['col_1', 'col_2'], contamination: 0.05 },
    columns,
    rows: [
      {
        row_index: 0,
        values: columns.map((_, index) => `v${index + 1}`),
        score: 0.5,
        status: 'Normal',
      },
    ],
  };
}
