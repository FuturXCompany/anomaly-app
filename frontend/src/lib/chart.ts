import type { DetectionResult, DetectRow } from '../api/types';
import type { ChartState } from '../state/types';

export const NORMAL_COLOR = '#1d4ed8';
export const ANOMALY_COLOR = '#b91c1c';
export const SELECTED_COLOR = '#111827';
export const MISSING_DISPLAY = '\u2014';
export const MAX_TOOLTIP_COLUMNS = 20;

/** One flat array per plotted point: `[row_index, ...values, score, status]`. */
export type CustomDatum = (string | number | null)[];

export interface PlotlyTrace {
  type: string;
  mode: string;
  name: string;
  x: (number | string | null)[];
  y: (number | null)[];
  customdata: CustomDatum[];
  hovertemplate: string;
  marker: Record<string, unknown>;
  line?: Record<string, unknown>;
}

function numericValue(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The first datetime column of the dataset, or `null` when there is none. */
export function firstDatetimeColumn(results: DetectionResult): string | null {
  const column = results.columns.find((candidate) => candidate.type === 'datetime');
  return column ? column.name : null;
}

/**
 * Builds the `customdata` array once per run. Every entry is
 * `[row_index, value_1 ... value_N, score, status]`, with a missing value shown
 * as an em dash.
 */
export function buildCustomData(results: DetectionResult): CustomDatum[] {
  return results.rows.map((row) => [
    row.row_index,
    ...results.columns.map((_, index) => {
      const value = row.values[index];
      return value === null || value === undefined ? MISSING_DISPLAY : value;
    }),
    row.score,
    row.status,
  ]);
}

/**
 * Builds the explicit hover template. Plotly's default tooltip is never used:
 * the template lists one `<column name>: %{customdata[j]}` line per original
 * column, then the anomaly score and the status, and `<extra></extra>` removes
 * the secondary trace-name box.
 *
 * With more than 20 original columns the template lists the two plotted columns
 * and the analysed columns, then a note about the remaining ones.
 */
export function buildHoverTemplate(results: DetectionResult, plottedColumns: string[]): string {
  const columns = results.columns;
  const decimals = results.summary.score_decimals ?? 4;
  const scoreIndex = columns.length + 1;
  const statusIndex = columns.length + 2;

  let included: number[];
  if (columns.length <= MAX_TOOLTIP_COLUMNS) {
    included = columns.map((_, index) => index);
  } else {
    const wanted = new Set<string>([...plottedColumns, ...results.params.columns]);
    included = columns
      .map((column, index) => (wanted.has(column.name) ? index : -1))
      .filter((index) => index >= 0);
  }

  const parts: string[] = ['<b>Row %{customdata[0]}</b>'];
  for (const index of included) {
    parts.push(`${columns[index].name}: %{customdata[${index + 1}]}`);
  }
  const omitted = columns.length - included.length;
  if (omitted > 0) {
    parts.push(`\u2026 ${omitted} more columns in the results table`);
  }
  parts.push(`Anomaly score: %{customdata[${scoreIndex}]:.${decimals}f}`);
  parts.push(`Status: %{customdata[${statusIndex}]}`);

  return `${parts.join('<br>')}<extra></extra>`;
}

function resolveColumns(results: DetectionResult, chart: ChartState): { x: string; y: string } {
  const analysed = results.params.columns;
  const fallback = results.columns[0]?.name ?? '';
  const x = chart.xColumn ?? analysed[0] ?? fallback;
  const y = chart.yColumn ?? analysed[1] ?? x;
  return { x, y };
}

/**
 * Builds the Plotly traces for the current view. Normal and anomaly points
 * differ by shape and colour, and every trace carries the same `customdata` and
 * `hovertemplate` pair so the tooltip shows the same fields in both views.
 * A trace without any point is left out, so a run that flagged nothing shows no
 * empty anomaly series in the legend.
 */
export function buildChartData(
  results: DetectionResult,
  chart: ChartState,
  selectedRowIndex: number | null,
): PlotlyTrace[] {
  const customdata = buildCustomData(results);
  const { x: xColumn, y: yColumn } = resolveColumns(results, chart);
  const hovertemplate = buildHoverTemplate(results, [xColumn, yColumn]);

  const xIndex = results.columns.findIndex((column) => column.name === xColumn);
  const yIndex = results.columns.findIndex((column) => column.name === yColumn);
  const datetimeColumn = firstDatetimeColumn(results);
  const datetimeIndex = datetimeColumn
    ? results.columns.findIndex((column) => column.name === datetimeColumn)
    : -1;

  const xValue = (row: DetectRow): number | string | null => {
    if (chart.mode === 'timeseries') {
      if (datetimeIndex >= 0) return row.values[datetimeIndex] ?? null;
      return row.row_index;
    }
    return xIndex >= 0 ? numericValue(row.values[xIndex]) : null;
  };
  const yValue = (row: DetectRow): number | null =>
    yIndex >= 0 ? numericValue(row.values[yIndex]) : null;

  const normalIndexes: number[] = [];
  const anomalyIndexes: number[] = [];
  results.rows.forEach((row, index) => {
    if (row.status === 'Anomaly') anomalyIndexes.push(index);
    else normalIndexes.push(index);
  });

  const points = (indexes: number[]) => ({
    x: indexes.map((index) => xValue(results.rows[index])),
    y: indexes.map((index) => yValue(results.rows[index])),
    customdata: indexes.map((index) => customdata[index]),
  });

  const normal = points(normalIndexes);
  const anomalies = points(anomalyIndexes);
  const traces: PlotlyTrace[] = [];

  if (normal.x.length > 0) {
    const normalTrace: PlotlyTrace = {
      type: 'scattergl',
      mode: chart.mode === 'timeseries' ? 'lines+markers' : 'markers',
      name: 'Normal',
      x: normal.x,
      y: normal.y,
      customdata: normal.customdata,
      hovertemplate,
      marker: { color: NORMAL_COLOR, size: 6, opacity: 0.75, symbol: 'circle' },
    };
    if (chart.mode === 'timeseries') {
      normalTrace.line = { color: NORMAL_COLOR, width: 1 };
    }
    traces.push(normalTrace);
  }

  if (chart.showAnomalies && anomalies.x.length > 0) {
    traces.push({
      type: 'scattergl',
      mode: 'markers',
      name: 'Anomaly',
      x: anomalies.x,
      y: anomalies.y,
      customdata: anomalies.customdata,
      hovertemplate,
      marker: { color: ANOMALY_COLOR, size: 10, opacity: 0.95, symbol: 'diamond' },
    });
  }

  if (selectedRowIndex !== null) {
    const index = results.rows.findIndex((row) => row.row_index === selectedRowIndex);
    if (index >= 0) {
      traces.push({
        type: 'scattergl',
        mode: 'markers',
        name: 'Selected row',
        x: [xValue(results.rows[index])],
        y: [yValue(results.rows[index])],
        customdata: [customdata[index]],
        hovertemplate,
        marker: {
          color: 'rgba(0,0,0,0)',
          size: 16,
          symbol: 'circle-open',
          line: { color: SELECTED_COLOR, width: 2 },
        },
      });
    }
  }

  return traces;
}

/** The Plotly layout for the current view. */
export function buildChartLayout(
  results: DetectionResult,
  chart: ChartState,
): Record<string, unknown> {
  const { x: xColumn, y: yColumn } = resolveColumns(results, chart);
  const datetimeColumn = firstDatetimeColumn(results);
  const xTitle = chart.mode === 'timeseries' ? (datetimeColumn ?? 'Row index') : xColumn;
  const title =
    chart.mode === 'timeseries' ? `${yColumn} over ${xTitle}` : `${yColumn} against ${xColumn}`;

  return {
    title: { text: title, font: { size: 16 } },
    xaxis: { title: { text: xTitle }, zeroline: false, automargin: true },
    yaxis: { title: { text: yColumn }, zeroline: false, automargin: true },
    legend: { orientation: 'h', y: -0.25 },
    hovermode: 'closest',
    dragmode: 'zoom',
    margin: { l: 64, r: 24, t: 56, b: 72 },
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#ffffff',
    font: { color: '#111827', family: 'system-ui, -apple-system, sans-serif' },
    transition: { duration: 0 },
    uirevision: `${results.run_id}:${xColumn}:${yColumn}:${chart.mode}`,
  };
}

/** The text alternative describing what the chart shows. */
export function buildChartAriaLabel(results: DetectionResult, chart: ChartState): string {
  const { rows_analysed, anomaly_count } = results.summary;
  const anomalyText =
    anomaly_count === 1
      ? '1 anomaly is marked with diamonds'
      : `${anomaly_count} anomalies are marked with diamonds`;
  const { x: xColumn, y: yColumn } = resolveColumns(results, chart);

  if (chart.mode === 'timeseries') {
    const datetimeColumn = firstDatetimeColumn(results);
    return (
      `Time-series plot of ${yColumn} over ${datetimeColumn ?? 'row index'} ` +
      `for ${rows_analysed} rows; ${anomalyText}.`
    );
  }
  return `Scatter plot of ${xColumn} against ${yColumn} for ${rows_analysed} rows; ${anomalyText}.`;
}
