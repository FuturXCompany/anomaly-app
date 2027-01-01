import { useCallback, useEffect, useReducer, useRef } from 'react';
import { ApiError, deleteDataset, getConfig, runDetection, uploadDataset } from './api/client';
import type { AppConfig } from './api/types';
import { initialState, reducer } from './state/reducer';
import { AnomalyChart } from './components/AnomalyChart';
import { ColumnSelector } from './components/ColumnSelector';
import { ErrorMessage } from './components/ErrorMessage';
import { ExportButton } from './components/ExportButton';
import { LiveRegion } from './components/LiveRegion';
import { PreviewPanel } from './components/PreviewPanel';
import { ResultsTable } from './components/ResultsTable';
import { SensitivityControl } from './components/SensitivityControl';
import { SummaryMetrics } from './components/SummaryMetrics';
import { UploadPanel } from './components/UploadPanel';

const FALLBACK_CONFIG: AppConfig = {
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

function toApiError(error: unknown, fallbackMessage: string): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(0, 'internal_error', fallbackMessage, {});
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const datasetIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getConfig()
      .then((config) => {
        if (!cancelled) dispatch({ type: 'config/loaded', config });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const apiError = toApiError(
          error,
          'The configuration could not be loaded. The documented defaults are used instead.',
        );
        dispatch({ type: 'config/failed', message: apiError.message });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleFileSelected = useCallback((file: File) => {
    const previousId = datasetIdRef.current;
    datasetIdRef.current = null;
    if (previousId) void deleteDataset(previousId);

    dispatch({ type: 'upload/started', fileName: file.name });
    uploadDataset(file, (percent) => dispatch({ type: 'upload/progress', progress: percent }))
      .then((dataset) => {
        datasetIdRef.current = dataset.dataset_id;
        dispatch({ type: 'upload/succeeded', dataset });
      })
      .catch((error: unknown) => {
        const apiError = toApiError(error, 'The upload failed unexpectedly. Try again.');
        dispatch({ type: 'upload/failed', code: apiError.code, message: apiError.message });
      });
  }, []);

  const handleRunDetection = useCallback(() => {
    const dataset = state.dataset;
    if (!dataset) return;
    if (state.selectedColumns.length === 0) {
      dispatch({
        type: 'detect/failed',
        code: 'no_columns_selected',
        message: 'Select at least one numeric column to analyse.',
      });
      return;
    }

    dispatch({ type: 'detect/started' });
    runDetection({
      dataset_id: dataset.dataset_id,
      columns: state.selectedColumns,
      contamination: state.contamination,
    })
      .then((results) => dispatch({ type: 'detect/succeeded', results }))
      .catch((error: unknown) => {
        const apiError = toApiError(error, 'Detection failed unexpectedly. Try again.');
        dispatch({ type: 'detect/failed', code: apiError.code, message: apiError.message });
      });
  }, [state.dataset, state.selectedColumns, state.contamination]);

  const config = state.config ?? FALLBACK_CONFIG;
  const detecting = state.phase === 'detecting';
  const uploadError = state.error?.scope === 'upload' ? state.error : null;
  const detectError = state.error?.scope === 'detect' ? state.error : null;

  return (
    <div className="app">
      <LiveRegion message={state.announcement} error={state.error?.message ?? ''} />

      <header className="app-header">
        <h1>Anomaly detection</h1>
        <p className="app-intro">
          Upload a CSV dataset, choose the numeric columns to analyse and inspect the rows the model
          flags as anomalies.
        </p>
      </header>

      <main className="app-main">
        <UploadPanel
          config={state.config}
          phase={state.phase}
          progress={state.uploadProgress}
          error={uploadError}
          onFileSelected={handleFileSelected}
        />

        {state.dataset && <PreviewPanel dataset={state.dataset} />}

        {state.dataset && (
          <section className="panel" aria-labelledby="detection-heading">
            <h2 id="detection-heading">3. Detection</h2>
            <ColumnSelector
              dataset={state.dataset}
              selected={state.selectedColumns}
              maxDefault={config.max_default_selected_columns}
              disabled={detecting}
              onToggle={(column) => dispatch({ type: 'columns/toggled', column })}
            />
            <SensitivityControl
              value={state.contamination}
              config={config}
              disabled={detecting}
              onChange={(value) => dispatch({ type: 'contamination/changed', value })}
            />
            <div className="detection-actions">
              <button
                type="button"
                className="button primary"
                onClick={handleRunDetection}
                disabled={detecting}
              >
                {detecting ? 'Running detection\u2026' : 'Run detection'}
              </button>
              {detecting && (
                <p className="help-text" role="status">
                  Running detection on {state.selectedColumns.length} columns.
                </p>
              )}
            </div>
            <ErrorMessage error={detectError} />
          </section>
        )}

        {state.results && <SummaryMetrics results={state.results} />}

        {state.results && (
          <AnomalyChart
            results={state.results}
            chart={state.chart}
            selectedRowIndex={state.selectedRowIndex}
            onChartChange={(patch) => dispatch({ type: 'chart/changed', patch })}
          />
        )}

        <ResultsTable
          results={state.results}
          statusFilter={state.statusFilter}
          sort={state.sort}
          page={state.page}
          pageSize={state.pageSize}
          selectedRowIndex={state.selectedRowIndex}
          onFilterChange={(filter) => dispatch({ type: 'filter/changed', filter })}
          onSortChange={(key) => dispatch({ type: 'sort/changed', key })}
          onPageChange={(page) => dispatch({ type: 'page/changed', page })}
          onPageSizeChange={(pageSize) => dispatch({ type: 'pageSize/changed', pageSize })}
          onSelectRow={(rowIndex) => dispatch({ type: 'row/selected', rowIndex })}
        />

        <ExportButton results={state.results} fileName={state.dataset?.file_name ?? null} />
      </main>
    </div>
  );
}
