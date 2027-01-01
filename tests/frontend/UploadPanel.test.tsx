import { fireEvent, render, screen } from '@testing-library/react';
import { UploadPanel } from '../../frontend/src/components/UploadPanel';
import type { AppError, Phase } from '../../frontend/src/state/types';
import { config } from './fixtures';

interface Options {
  phase?: Phase;
  progress?: number | null;
  error?: AppError | null;
}

function renderPanel(options: Options = {}) {
  const onFileSelected = vi.fn();
  render(
    <UploadPanel
      config={config}
      phase={options.phase ?? 'empty'}
      progress={options.progress ?? null}
      error={options.error ?? null}
      onFileSelected={onFileSelected}
    />,
  );
  return { onFileSelected };
}

function csvFile(name = 'sales.csv', content = 'a,b\n1,2\n') {
  return new File([content], name, { type: 'text/csv' });
}

describe('UploadPanel', () => {
  it('offers a labelled file input that accepts only .csv files', () => {
    renderPanel();
    const input = screen.getByLabelText('Choose file');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', '.csv');
    expect(input).toHaveAttribute('aria-describedby', 'upload-help');
  });

  it('rejects a file that is not a .csv and names the accepted format', () => {
    const { onFileSelected } = renderPanel();
    const input = screen.getByLabelText('Choose file');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'book.xlsx', { type: 'application/vnd.ms-excel' })] },
    });
    expect(screen.getByText(/book\.xlsx is not accepted/)).toBeInTheDocument();
    expect(screen.getByText(/Error:/)).toBeInTheDocument();
    expect(onFileSelected).not.toHaveBeenCalled();
  });

  it('rejects an empty file', () => {
    const { onFileSelected } = renderPanel();
    fireEvent.change(screen.getByLabelText('Choose file'), {
      target: { files: [new File([], 'empty.csv', { type: 'text/csv' })] },
    });
    expect(screen.getByText(/The file is empty/)).toBeInTheDocument();
    expect(onFileSelected).not.toHaveBeenCalled();
  });

  it('rejects a file larger than the documented limit and states the limit', () => {
    const { onFileSelected } = renderPanel();
    const big = csvFile('big.csv');
    Object.defineProperty(big, 'size', { value: 20000000 });
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [big] } });
    expect(screen.getByText(/the largest accepted file is 10 MiB/)).toBeInTheDocument();
    expect(onFileSelected).not.toHaveBeenCalled();
  });

  it('accepts a valid .csv file', () => {
    const { onFileSelected } = renderPanel();
    const file = csvFile();
    fireEvent.change(screen.getByLabelText('Choose file'), { target: { files: [file] } });
    expect(onFileSelected).toHaveBeenCalledWith(file);
    expect(screen.queryByText(/Error:/)).not.toBeInTheDocument();
  });

  it('accepts a file dropped on the drop zone', () => {
    const { onFileSelected } = renderPanel();
    const file = csvFile('dropped.csv');
    fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files: [file] } });
    expect(onFileSelected).toHaveBeenCalledWith(file);
  });

  it('shows a visible drop state while a file is dragged over it', () => {
    renderPanel();
    const zone = screen.getByTestId('drop-zone');
    expect(zone.className).not.toContain('is-dragging');
    fireEvent.dragOver(zone);
    expect(zone.className).toContain('is-dragging');
    fireEvent.dragLeave(zone);
    expect(zone.className).not.toContain('is-dragging');
  });

  it('shows progress and blocks a second upload while uploading', () => {
    renderPanel({ phase: 'uploading', progress: 42 });
    const bar = screen.getByRole('progressbar') as HTMLProgressElement;
    expect(bar.value).toBe(42);
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getByLabelText('Choose file')).toBeDisabled();
  });

  it('shows the server error next to the upload control', () => {
    renderPanel({
      error: {
        scope: 'upload',
        code: 'csv_parse_error',
        message: 'No delimiter was found. The file must be a table separated by commas.',
      },
    });
    expect(screen.getByText(/No delimiter was found/)).toBeInTheDocument();
  });

  it('ignores a drop while an upload is already running', () => {
    const { onFileSelected } = renderPanel({ phase: 'uploading', progress: 10 });
    fireEvent.drop(screen.getByTestId('drop-zone'), {
      dataTransfer: { files: [csvFile('second.csv')] },
    });
    expect(onFileSelected).not.toHaveBeenCalled();
  });
});
