import { useEffect, useState } from 'react';
import type { AppConfig } from '../api/types';

interface SensitivityControlProps {
  value: number;
  config: AppConfig;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/**
 * The sensitivity (contamination) control: a number input and a range slider
 * that stay in sync, with the range taken from the server configuration.
 */
export function SensitivityControl({
  value,
  config,
  disabled = false,
  onChange,
}: SensitivityControlProps) {
  const { min, max, step, default: defaultValue } = config.contamination;
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const handleNumber = (raw: string) => {
    setText(raw);
    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) onChange(parsed);
  };

  const handleRange = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) onChange(parsed);
  };

  return (
    <div className="sensitivity">
      <label htmlFor="contamination-number">Sensitivity (expected proportion of anomalies)</label>
      <div className="sensitivity-inputs">
        <input
          id="contamination-number"
          type="number"
          min={min}
          max={max}
          step={step}
          value={text}
          disabled={disabled}
          aria-describedby="contamination-help"
          onChange={(event) => handleNumber(event.target.value)}
        />
        <input
          id="contamination-range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label="Sensitivity slider"
          aria-describedby="contamination-help"
          onChange={(event) => handleRange(event.target.value)}
        />
      </div>
      <p id="contamination-help" className="help-text">
        Expected proportion of anomalies. Raising it flags more rows; lowering it flags fewer.
        Valid range {min} to {max}; default {defaultValue}.
      </p>
    </div>
  );
}
