import type { DatasetPreview } from '../api/types';
import { formatBytes, formatCell, formatCount, formatDelimiter } from '../lib/format';

interface PreviewPanelProps {
  dataset: DatasetPreview;
}

/** What was read from the file: row count, columns, sample rows and warnings. */
export function PreviewPanel({ dataset }: PreviewPanelProps) {
  const hasNumeric = dataset.numeric_columns.length > 0;

  return (
    <section className="panel" aria-labelledby="preview-heading">
      <h2 id="preview-heading">2. Preview</h2>
      <p className="preview-summary">
        <strong>{formatCount(dataset.row_count)}</strong> data rows and{' '}
        <strong>{formatCount(dataset.column_count)}</strong> columns read from{' '}
        <span className="file-name">{dataset.file_name}</span> ({formatBytes(dataset.size_bytes)},
        encoding {dataset.encoding}, delimiter {formatDelimiter(dataset.delimiter)}).
      </p>

      {!hasNumeric && (
        <p className="notice">
          No column in this file is numeric, so detection cannot run. Upload a file with at least
          one numeric column to analyse.
        </p>
      )}

      <h3>Columns</h3>
      <ul className="column-list">
        {dataset.columns.map((column) => (
          <li key={column.name} className="column-item">
            <span className="column-name">{column.name}</span>
            <span className={`badge badge-${column.type}`}>{column.type}</span>
            <span className="column-missing">{formatCount(column.missing_count)} missing</span>
          </li>
        ))}
      </ul>

      <h3>Sample rows</h3>
      <div className="table-scroll">
        <table className="data-table">
          <caption>
            First {dataset.sample_rows.length} of {formatCount(dataset.row_count)} rows
          </caption>
          <thead>
            <tr>
              {dataset.columns.map((column) => (
                <th key={column.name} scope="col">
                  {column.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dataset.sample_rows.map((row) => (
              <tr key={row.row_index}>
                {dataset.columns.map((column, index) => (
                  <td key={column.name}>{formatCell(row.values[index])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dataset.warnings.length > 0 && (
        <>
          <h3>Warnings</h3>
          <ul className="warning-list">
            {dataset.warnings.map((warning, index) => (
              <li key={`${warning.code}-${index}`}>{warning.message}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
