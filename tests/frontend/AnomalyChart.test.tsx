import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Plotly from 'plotly.js-dist-min';
import { AnomalyChart } from '../../frontend/src/components/AnomalyChart';
import type { DetectionResult } from '../../frontend/src/api/types';
import type { ChartState } from '../../frontend/src/state/types';
import { results } from './fixtures';

const captured = vi.hoisted(() => ({
  data: [] as { name: string; hovertemplate: string; customdata: unknown[] }[],
  layout: {} as Record<string, unknown>,
}));

vi.mock('plotly.js-dist-min', () => ({
  default: { relayout: vi.fn(() => Promise.resolve()) },
}));

vi.mock('react-plotly.js/factory', async () => {
  const React = await import('react');
  return {
    default: () => (props: Record<string, unknown>) => {
      captured.data = props.data as typeof captured.data;
      captured.layout = props.layout as Record<string, unknown>;
      const onInitialized = props.onInitialized as
        | ((figure: unknown, div: HTMLElement) => void)
        | undefined;
      const ref = React.useRef<HTMLDivElement | null>(null);
      const init = React.useRef(onInitialized);
      init.current = onInitialized;
      React.useEffect(() => {
        if (ref.current && init.current) init.current({}, ref.current);
      }, []);
      return React.createElement('div', { 'data-testid': 'plotly-chart', ref });
    },
  };
});

const scatterChart: ChartState = {
  xColumn: 'amount',
  yColumn: 'quantity',
  mode: 'scatter',
  showAnomalies: true,
};

function renderChart(
  chart: ChartState = scatterChart,
  detection: DetectionResult = results,
  selectedRowIndex: number | null = null,
) {
  const onChartChange = vi.fn();

  // The chart is controlled: the parent applies each patch and passes the new
  // state back down, so the controls always reflect the current selection.
  function Harness() {
    const [state, setState] = useState<ChartState>(chart);
    return (
      <AnomalyChart
        results={detection}
        chart={state}
        selectedRowIndex={selectedRowIndex}
        onChartChange={(patch) => {
          onChartChange(patch);
          setState((previous) => ({ ...previous, ...patch }));
        }}
      />
    );
  }

  render(<Harness />);
  return { onChartChange };
}

describe('AnomalyChart', () => {
  it('renders the Normal and Anomaly traces', () => {
    renderChart();
    expect(screen.getByTestId('plotly-chart')).toBeInTheDocument();
    expect(captured.data.map((trace) => trace.name)).toEqual(['Normal', 'Anomaly']);
  });

  it('gives every trace the documented tooltip', () => {
    renderChart();
    for (const trace of captured.data) {
      expect(trace.hovertemplate).toContain('<b>Row %{customdata[0]}</b>');
      expect(trace.hovertemplate).toContain('Anomaly score: %{customdata[6]:.4f}');
      expect(trace.hovertemplate).toContain('Status: %{customdata[7]}');
      expect(trace.hovertemplate).toContain('<extra></extra>');
    }
  });

  it('describes the plot for assistive technology', () => {
    renderChart();
    const image = screen.getByRole('img');
    expect(image).toHaveAttribute(
      'aria-label',
      'Scatter plot of amount against quantity for 12 rows; 2 anomalies are marked with diamonds.',
    );
  });

  it('states when no anomaly was detected', () => {
    const noAnomalies: DetectionResult = {
      ...results,
      summary: {
        ...results.summary,
        anomaly_count: 0,
        anomaly_percentage: 0,
        threshold_score: null,
      },
      rows: results.rows.map((row) => ({ ...row, status: 'Normal' as const })),
    };
    renderChart(scatterChart, noAnomalies);
    expect(screen.getByText('No anomalies were detected at this sensitivity.')).toBeInTheDocument();
    expect(captured.data.map((trace) => trace.name)).toEqual(['Normal']);
  });

  it('states when every row was flagged', () => {
    const allAnomalies: DetectionResult = {
      ...results,
      summary: {
        ...results.summary,
        anomaly_count: 12,
        anomaly_percentage: 100,
        threshold_score: 0.1023,
      },
      rows: results.rows.map((row) => ({ ...row, status: 'Anomaly' as const })),
    };
    renderChart(scatterChart, allAnomalies);
    expect(
      screen.getByText('Every row was flagged as an anomaly at this sensitivity.'),
    ).toBeInTheDocument();
  });

  it('lets the user choose the column on each axis', () => {
    const { onChartChange } = renderChart();
    fireEvent.change(screen.getByLabelText('X axis column'), { target: { value: 'quantity' } });
    expect(onChartChange).toHaveBeenCalledWith({ xColumn: 'quantity' });
    fireEvent.change(screen.getByLabelText('Y axis column'), { target: { value: 'amount' } });
    expect(onChartChange).toHaveBeenCalledWith({ yColumn: 'amount' });
  });

  it('switches between the scatter and the time-series view', () => {
    const { onChartChange } = renderChart();
    fireEvent.click(screen.getByLabelText(/Time series/));
    expect(onChartChange).toHaveBeenCalledWith({ mode: 'timeseries' });
    fireEvent.click(screen.getByLabelText('Scatter'));
    expect(onChartChange).toHaveBeenCalledWith({ mode: 'scatter' });
  });

  it('toggles the anomaly points', () => {
    const { onChartChange } = renderChart();
    fireEvent.click(screen.getByLabelText('Show anomalies'));
    expect(onChartChange).toHaveBeenCalledWith({ showAnomalies: false });
  });

  it('resets the view to the full axis ranges', () => {
    renderChart();
    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));
    expect(Plotly.relayout).toHaveBeenCalledWith(expect.any(HTMLElement), {
      'xaxis.autorange': true,
      'yaxis.autorange': true,
    });
  });

  it('marks the selected row in the chart', () => {
    renderChart(scatterChart, results, 1);
    expect(captured.data.map((trace) => trace.name)).toEqual([
      'Normal',
      'Anomaly',
      'Selected row',
    ]);
  });
});
