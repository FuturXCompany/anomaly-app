import type { DetectionResult } from '../api/types';
import { formatCount, formatPercentage, formatThreshold } from '../lib/format';

interface SummaryMetricsProps {
  results: DetectionResult;
}

/** The headline numbers of the current run. */
export function SummaryMetrics({ results }: SummaryMetricsProps) {
  const { rows_analysed, anomaly_count, anomaly_percentage, threshold_score, score_decimals } =
    results.summary;

  return (
    <section className="panel" aria-labelledby="summary-heading">
      <h2 id="summary-heading">4. Summary</h2>
      <dl className="metrics">
        <div className="metric">
          <dt>Rows analysed</dt>
          <dd>{formatCount(rows_analysed)}</dd>
        </div>
        <div className="metric">
          <dt>Anomalies detected</dt>
          <dd>{formatCount(anomaly_count)}</dd>
        </div>
        <div className="metric">
          <dt>Percentage of anomalies</dt>
          <dd>{formatPercentage(anomaly_percentage)}</dd>
        </div>
        <div className="metric">
          <dt>Threshold score</dt>
          <dd>{formatThreshold(threshold_score, score_decimals)}</dd>
        </div>
      </dl>
    </section>
  );
}
