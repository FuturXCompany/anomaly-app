import type { DetectionResult } from '../api/types';
import { buildCsv, buildFileName, downloadCsv } from '../lib/csv';

interface ExportButtonProps {
  results: DetectionResult | null;
  fileName: string | null;
}

/**
 * Downloads the processed dataset. The CSV is serialised in the browser from the
 * same array the results table renders, so the file matches the table exactly.
 */
export function ExportButton({ results, fileName }: ExportButtonProps) {
  const handleClick = () => {
    if (!results) return;
    downloadCsv(buildFileName(fileName ?? 'dataset.csv'), buildCsv(results));
  };

  return (
    <section className="panel" aria-labelledby="export-heading">
      <h2 id="export-heading">7. Export</h2>
      <button type="button" className="button" onClick={handleClick} disabled={!results}>
        Download results as CSV
      </button>
      <p className="help-text">
        The file contains every original column plus Anomaly Score and Status, in the same order as
        the results table. Rows that were skipped while parsing the file are not in the table and
        are not in the export.
      </p>
    </section>
  );
}
