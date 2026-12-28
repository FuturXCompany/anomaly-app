import type { DatasetPreview } from '../api/types';

interface ColumnSelectorProps {
  dataset: DatasetPreview;
  selected: string[];
  maxDefault: number;
  disabled?: boolean;
  onToggle: (name: string) => void;
}

/**
 * One checkbox per column. Non-numeric columns are shown but disabled, because
 * only numeric columns can be analysed.
 */
export function ColumnSelector({
  dataset,
  selected,
  maxDefault,
  disabled = false,
  onToggle,
}: ColumnSelectorProps) {
  const numericCount = dataset.numeric_columns.length;

  return (
    <fieldset className="column-selector">
      <legend>Columns to analyse</legend>
      {numericCount > maxDefault && (
        <p className="help-text">
          The first {maxDefault} numeric columns are selected by default; you can select more.
        </p>
      )}
      <ul className="column-options">
        {dataset.columns.map((column) => {
          const numeric = column.type === 'numeric';
          const id = `column-option-${column.index}`;
          return (
            <li key={column.name} className="column-option">
              <input
                id={id}
                type="checkbox"
                checked={selected.includes(column.name)}
                disabled={!numeric || disabled}
                onChange={() => onToggle(column.name)}
              />
              <label htmlFor={id}>{column.name}</label>
              {!numeric && (
                <span className="column-note">{'not numeric \u2014 cannot be analysed'}</span>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
