import { describe, expect, it } from 'vitest';
import {
  ANOMALY_COLOR,
  NORMAL_COLOR,
  SELECTED_COLOR,
  buildChartAriaLabel,
  buildChartData,
  buildChartLayout,
  buildCustomData,
  buildHoverTemplate,
  firstDatetimeColumn,
} from '../../frontend/src/lib/chart';
import type { ChartState } from '../../frontend/src/state/types';
import { results, wideResults } from './fixtures';

const scatterChart: ChartState = {
  xColumn: 'amount',
  yColumn: 'quantity',
  mode: 'scatter',
  showAnomalies: true,
};

const timeseriesChart: ChartState = {
  xColumn: 'amount',
  yColumn: 'quantity',
  mode: 'timeseries',
  showAnomalies: true,
};

describe('buildCustomData', () => {
  it('puts the row index, the values, the score and the status in one flat array', () => {
    const customdata = buildCustomData(results);
    expect(customdata).toHaveLength(12);
    expect(customdata[0]).toEqual([
      0,
      '2024-01-01',
      '12.5',
      '3',
      'north',
      'gift wrap',
      0.1023,
      'Normal',
    ]);
  });

  it('shows a missing value as an em dash', () => {
    const customdata = buildCustomData(results);
    expect(customdata[1][2]).toBe('\u2014');
    expect(customdata[1][7]).toBe('Anomaly');
  });
});

describe('buildHoverTemplate', () => {
  it('lists every original column, the score and the status', () => {
    const template = buildHoverTemplate(results, ['amount', 'quantity']);
    expect(template).toBe(
      '<b>Row %{customdata[0]}</b><br>' +
        'date: %{customdata[1]}<br>' +
        'amount: %{customdata[2]}<br>' +
        'quantity: %{customdata[3]}<br>' +
        'region: %{customdata[4]}<br>' +
        'notes: %{customdata[5]}<br>' +
        'Anomaly score: %{customdata[6]:.4f}<br>' +
        'Status: %{customdata[7]}<extra></extra>',
    );
  });

  it('never uses the default Plotly tooltip', () => {
    const template = buildHoverTemplate(results, ['amount', 'quantity']);
    expect(template).toContain('<extra></extra>');
    expect(template).not.toContain('%{x}');
    expect(template).not.toContain('%{y}');
  });

  it('truncates the tooltip when there are more than 20 original columns', () => {
    const wide = wideResults(25);
    const template = buildHoverTemplate(wide, ['col_1', 'col_2']);
    expect(template).toContain('col_1: %{customdata[1]}');
    expect(template).toContain('col_2: %{customdata[2]}');
    expect(template).toContain('col_3: %{customdata[3]}');
    expect(template).not.toContain('col_4:');
    expect(template).toContain('\u2026 22 more columns in the results table');
    expect(template).toContain('Anomaly score: %{customdata[26]:.4f}');
    expect(template).toContain('Status: %{customdata[27]}');
  });

  it('keeps the score and status lines when the tooltip is truncated', () => {
    const wide = wideResults(30);
    const template = buildHoverTemplate(wide, ['col_1', 'col_2']);
    expect(template.endsWith('Status: %{customdata[32]}<extra></extra>')).toBe(true);
  });
});

describe('buildChartData in scatter mode', () => {
  const traces = buildChartData(results, scatterChart, null);

  it('builds a Normal and an Anomaly trace', () => {
    expect(traces.map((trace) => trace.name)).toEqual(['Normal', 'Anomaly']);
    expect(traces.every((trace) => trace.type === 'scattergl')).toBe(true);
  });

  it('separates the points by status', () => {
    expect(traces[0].x).toHaveLength(10);
    expect(traces[1].x).toHaveLength(2);
  });

  it('distinguishes normal and anomaly points by shape and colour', () => {
    expect(traces[0].marker.color).toBe(NORMAL_COLOR);
    expect(traces[0].marker.symbol).toBe('circle');
    expect(traces[1].marker.color).toBe(ANOMALY_COLOR);
    expect(traces[1].marker.symbol).toBe('diamond');
  });

  it('plots the two chosen columns on the axes', () => {
    expect(traces[1].x).toEqual([null, 19]);
    expect(traces[1].y).toEqual([7, 13]);
  });

  it('carries the same customdata and hovertemplate on every trace', () => {
    const template = buildHoverTemplate(results, ['amount', 'quantity']);
    expect(traces[0].hovertemplate).toBe(template);
    expect(traces[1].hovertemplate).toBe(template);
    expect(traces[1].customdata[0]).toEqual([
      1,
      '2024-01-02',
      '\u2014',
      '7',
      'south',
      'pallet',
      0.9123,
      'Anomaly',
    ]);
  });

  it('adds a selected-row marker when a row is selected', () => {
    const withSelection = buildChartData(results, scatterChart, 1);
    expect(withSelection.map((trace) => trace.name)).toEqual([
      'Normal',
      'Anomaly',
      'Selected row',
    ]);
    const selected = withSelection[2];
    expect(selected.x).toEqual([null]);
    expect(selected.y).toEqual([7]);
    expect(selected.marker.symbol).toBe('circle-open');
    expect(selected.marker.size).toBe(16);
    expect(selected.marker.line).toEqual({ color: SELECTED_COLOR, width: 2 });
    expect(selected.customdata[0][0]).toBe(1);
  });

  it('omits the anomaly trace when anomalies are hidden', () => {
    const hidden = buildChartData(results, { ...scatterChart, showAnomalies: false }, null);
    expect(hidden.map((trace) => trace.name)).toEqual(['Normal']);
  });
});

describe('buildChartData in time-series mode', () => {
  const traces = buildChartData(results, timeseriesChart, null);

  it('plots the datetime column on the x axis', () => {
    expect(traces[0].x[0]).toBe('2024-01-01');
    expect(traces[1].x).toEqual(['2024-01-02', '2024-01-12']);
  });

  it('draws the normal rows as a line with circle markers', () => {
    expect(traces[0].mode).toBe('lines+markers');
    expect(traces[0].marker.symbol).toBe('circle');
  });

  it('keeps the anomalies as a separate diamond trace', () => {
    expect(traces[1].mode).toBe('markers');
    expect(traces[1].marker.symbol).toBe('diamond');
  });

  it('uses the row index when the dataset has no datetime column', () => {
    const noDates = {
      ...results,
      columns: results.columns.map((column) =>
        column.name === 'date' ? { ...column, type: 'text' as const } : column,
      ),
    };
    expect(firstDatetimeColumn(noDates)).toBeNull();
    const indexTraces = buildChartData(noDates, timeseriesChart, null);
    expect(indexTraces[0].x[0]).toBe(0);
    expect(indexTraces[1].x).toEqual([1, 11]);
  });

  it('uses the same tooltip as the scatter view', () => {
    expect(traces[0].hovertemplate).toBe(buildHoverTemplate(results, ['amount', 'quantity']));
  });
});

describe('buildChartLayout', () => {
  it('titles the axes with the plotted columns', () => {
    const layout = buildChartLayout(results, scatterChart) as {
      xaxis: { title: { text: string } };
      yaxis: { title: { text: string } };
    };
    expect(layout.xaxis.title.text).toBe('amount');
    expect(layout.yaxis.title.text).toBe('quantity');
  });

  it('titles the x axis with the datetime column in time-series mode', () => {
    const layout = buildChartLayout(results, timeseriesChart) as {
      xaxis: { title: { text: string } };
    };
    expect(layout.xaxis.title.text).toBe('date');
  });
});

describe('buildChartAriaLabel', () => {
  it('describes the scatter plot', () => {
    expect(buildChartAriaLabel(results, scatterChart)).toBe(
      'Scatter plot of amount against quantity for 12 rows; 2 anomalies are marked with diamonds.',
    );
  });

  it('describes the time-series plot', () => {
    expect(buildChartAriaLabel(results, timeseriesChart)).toBe(
      'Time-series plot of quantity over date for 12 rows; 2 anomalies are marked with diamonds.',
    );
  });

  it('uses the singular when exactly one anomaly was found', () => {
    const one = {
      ...results,
      summary: { ...results.summary, anomaly_count: 1 },
    };
    expect(buildChartAriaLabel(one, scatterChart)).toContain('1 anomaly is marked with diamonds');
  });
});
