import { memo, useMemo, useState } from 'react';
import createPlotlyComponent from 'react-plotly.js/factory';
import Plotly from 'plotly.js-dist-min';
import type { DetectionResult } from '../api/types';
import type { ChartState } from '../state/types';
import {
  buildChartAriaLabel,
  buildChartData,
  buildChartLayout,
  firstDatetimeColumn,
} from '../lib/chart';

const Plot = createPlotlyComponent(Plotly);

const PLOT_CONFIG = { displaylogo: false, responsive: true };

interface AnomalyChartProps {
  results: DetectionResult;
  chart: ChartState;
  selectedRowIndex: number | null;
  onChartChange: (patch: Partial<ChartState>) => void;
}

function AnomalyChartComponent({
  results,
  chart,
  selectedRowIndex,
  onChartChange,
}: AnomalyChartProps) {
  const [graphDiv, setGraphDiv] = useState<HTMLElement | null>(null);

  const numericColumns = useMemo(
    () => results.columns.filter((column) => column.type === 'numeric').map((column) => column.name),
    [results],
  );
  const data = useMemo(
    () => buildChartData(results, chart, selectedRowIndex),
    [results, chart, selectedRowIndex],
  );
  const layout = useMemo(() => buildChartLayout(results, chart), [results, chart]);
  const ariaLabel = useMemo(() => buildChartAriaLabel(results, chart), [results, chart]);
  const datetimeColumn = useMemo(() => firstDatetimeColumn(results), [results]);

  const xColumn = chart.xColumn ?? numericColumns[0] ?? '';
  const yColumn = chart.yColumn ?? numericColumns[1] ?? xColumn;
  const { anomaly_count: anomalyCount, rows_analysed: rowsAnalysed } = results.summary;

  const resetView = () => {
    if (!graphDiv) return;
    void Plotly.relayout(graphDiv, { 'xaxis.autorange': true, 'yaxis.autorange': true });
  };

  return (
    <section className="panel" aria-labelledby="chart-heading">
      <h2 id="chart-heading">5. Chart</h2>

      <div className="chart-controls">
        <div className="control">
          <label htmlFor="chart-x">X axis column</label>
          <select
            id="chart-x"
            value={xColumn}
            onChange={(event) => onChartChange({ xColumn: event.target.value })}
          >
            {numericColumns.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="control">
          <label htmlFor="chart-y">Y axis column</label>
          <select
            id="chart-y"
            value={yColumn}
            onChange={(event) => onChartChange({ yColumn: event.target.value })}
          >
            {numericColumns.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="control chart-mode">
          <legend>View</legend>
          <label>
            <input
              type="radio"
              name="chart-mode"
              value="scatter"
              checked={chart.mode === 'scatter'}
              onChange={() => onChartChange({ mode: 'scatter' })}
            />{' '}
            Scatter
          </label>
          <label>
            <input
              type="radio"
              name="chart-mode"
              value="timeseries"
              checked={chart.mode === 'timeseries'}
              onChange={() => onChartChange({ mode: 'timeseries' })}
            />{' '}
            Time series{datetimeColumn ? ` (${datetimeColumn})` : ' (row index)'}
          </label>
        </fieldset>

        <div className="control">
          <input
            id="chart-show-anomalies"
            type="checkbox"
            checked={chart.showAnomalies}
            onChange={(event) => onChartChange({ showAnomalies: event.target.checked })}
          />
          <label htmlFor="chart-show-anomalies">Show anomalies</label>
        </div>

        <button type="button" className="button secondary" onClick={resetView}>
          Reset view
        </button>
      </div>

      {anomalyCount === 0 && (
        <p className="notice">No anomalies were detected at this sensitivity.</p>
      )}
      {rowsAnalysed > 0 && anomalyCount === rowsAnalysed && (
        <p className="notice">Every row was flagged as an anomaly at this sensitivity.</p>
      )}

      <div className="chart-container" role="img" aria-label={ariaLabel}>
        <Plot
          data={data}
          layout={layout}
          config={PLOT_CONFIG}
          onInitialized={(_figure, div) => setGraphDiv(div)}
          useResizeHandler
          style={{ width: '100%', height: '480px' }}
        />
      </div>

      <p className="visually-hidden">
        {ariaLabel} The same data, including each row&apos;s anomaly score and status, is available
        in the results table below.
      </p>
    </section>
  );
}

/** Memoised so table interaction does not re-render the chart. */
export const AnomalyChart = memo(AnomalyChartComponent);
