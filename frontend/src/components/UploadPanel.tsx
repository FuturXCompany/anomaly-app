import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import type { AppConfig } from '../api/types';
import type { AppError, Phase } from '../state/types';
import { formatBytes, formatCount } from '../lib/format';
import { ErrorMessage } from './ErrorMessage';

interface UploadPanelProps {
  config: AppConfig | null;
  phase: Phase;
  progress: number | null;
  error: AppError | null;
  onFileSelected: (file: File) => void;
}

const DEFAULT_MAX_FILE_SIZE_BYTES = 10485760;
const DEFAULT_ACCEPTED_EXTENSIONS = ['.csv'];

/**
 * The drop zone and the file picker. Client-side pre-checks reject a wrong
 * extension, an empty file and an oversized file before anything is uploaded.
 */
export function UploadPanel({ config, phase, progress, error, onFileSelected }: UploadPanelProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<{ code: string; message: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const busy = phase === 'uploading';
  const maxBytes = config?.max_file_size_bytes ?? DEFAULT_MAX_FILE_SIZE_BYTES;
  const accepted = config?.accepted_extensions ?? DEFAULT_ACCEPTED_EXTENSIONS;
  const acceptAttribute = accepted.join(',');
  const limitMib = (maxBytes / (1024 * 1024)).toFixed(0);

  const validate = (file: File): { code: string; message: string } | null => {
    const lower = file.name.toLowerCase();
    if (!accepted.some((extension) => lower.endsWith(extension.toLowerCase()))) {
      return {
        code: 'unsupported_file_type',
        message:
          `${file.name} is not accepted. Upload a file with the .csv extension ` +
          '(for example sales.csv).',
      };
    }
    if (file.size === 0) {
      return {
        code: 'empty_file',
        message:
          'The file is empty. Upload a .csv file with a header row and at least one data row.',
      };
    }
    if (file.size > maxBytes) {
      const mib = (file.size / (1024 * 1024)).toFixed(1);
      return {
        code: 'file_too_large',
        message:
          `The file is ${formatCount(file.size)} bytes (${mib} MiB); the largest accepted file ` +
          `is ${limitMib} MiB (${formatCount(maxBytes)} bytes).`,
      };
    }
    return null;
  };

  const accept = (file: File | null | undefined) => {
    if (!file || busy) return;
    const problem = validate(file);
    if (problem) {
      setLocalError(problem);
      return;
    }
    setLocalError(null);
    onFileSelected(file);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    accept(event.target.files?.[0]);
    // Allow picking the same file again after an error.
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!busy) setIsDragging(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const related = event.relatedTarget as Node | null | undefined;
    if (related && event.currentTarget.contains(related)) return;
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    accept(event.dataTransfer?.files?.[0]);
  };

  const shownError = localError ?? (error && error.scope === 'upload' ? error : null);

  return (
    <section className="panel" aria-labelledby="upload-heading">
      <h2 id="upload-heading">1. Upload your CSV</h2>
      <div
        className={`drop-zone${isDragging ? ' is-dragging' : ''}`}
        data-testid="drop-zone"
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <p className="drop-zone-text">
          Drag a CSV file onto this area, or use the button below. Accepted format:{' '}
          {accepted.join(', ')}, up to {formatBytes(maxBytes)}.
        </p>
        <div className="upload-choose">
          <input
            ref={inputRef}
            id="csv-file-input"
            className="visually-hidden"
            type="file"
            accept={acceptAttribute}
            onChange={handleChange}
            disabled={busy}
            aria-describedby="upload-help"
          />
          <label htmlFor="csv-file-input" className="button">
            Choose file
          </label>
        </div>
        <p id="upload-help" className="help-text">
          One .csv file with a header row and at least one data row, at most {formatBytes(maxBytes)}.
        </p>
        {busy && (
          <div className="upload-progress">
            <progress value={progress ?? 0} max={100} aria-label="Upload progress" />
            <span>{progress ?? 0}%</span>
          </div>
        )}
      </div>
      <ErrorMessage error={shownError} />
    </section>
  );
}
