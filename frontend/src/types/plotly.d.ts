// Minimal type declarations for the two Plotly packages the interface uses.
// `plotly.js-dist-min` ships a pre-built UMD bundle without TypeScript types and
// `react-plotly.js/factory` is the documented entry point for supplying it.

declare module 'plotly.js-dist-min' {
  const Plotly: {
    relayout: (graphDiv: HTMLElement, update: Record<string, unknown>) => Promise<unknown>;
    newPlot: (
      graphDiv: HTMLElement,
      data: unknown[],
      layout?: Record<string, unknown>,
      config?: Record<string, unknown>,
    ) => Promise<unknown>;
    purge: (graphDiv: HTMLElement) => void;
  };
  export default Plotly;
}

declare module 'react-plotly.js/factory' {
  import type { ComponentType, CSSProperties } from 'react';

  export interface PlotParams {
    data: unknown[];
    layout?: Record<string, unknown>;
    config?: Record<string, unknown>;
    frames?: unknown[];
    onInitialized?: (figure: unknown, graphDiv: HTMLElement) => void;
    onUpdate?: (figure: unknown, graphDiv: HTMLElement) => void;
    onPurge?: (figure: unknown, graphDiv: HTMLElement) => void;
    onError?: (error: Error) => void;
    onClick?: (event: unknown) => void;
    onHover?: (event: unknown) => void;
    onRelayout?: (event: unknown) => void;
    style?: CSSProperties;
    className?: string;
    useResizeHandler?: boolean;
    debug?: boolean;
    divId?: string;
    revision?: number;
  }

  const createPlotlyComponent: (plotly: unknown) => ComponentType<PlotParams>;
  export default createPlotlyComponent;
}
