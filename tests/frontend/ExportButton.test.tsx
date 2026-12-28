import { fireEvent, render, screen } from '@testing-library/react';
import { ExportButton } from '../../frontend/src/components/ExportButton';
import { results } from './fixtures';

const createObjectURL = vi.fn((_blob: Blob) => 'blob:mock');
const revokeObjectURL = vi.fn();

beforeEach(() => {
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  Object.defineProperty(URL, 'createObjectURL', {
    value: createObjectURL,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    value: revokeObjectURL,
    configurable: true,
    writable: true,
  });
});

/**
 * Reads a Blob as text through FileReader, which jsdom implements. The bytes are
 * decoded here rather than with `readAsText`, because `readAsText` strips a
 * leading byte-order mark and the export writes one so spreadsheets read the
 * file as UTF-8.
 */
function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result as ArrayBuffer);
      resolve(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('ExportButton', () => {
  it('is disabled until a detection run has finished', () => {
    render(<ExportButton results={null} fileName={null} />);
    expect(screen.getByRole('button', { name: /Download results as CSV/ })).toBeDisabled();
  });

  it('is enabled once results exist', () => {
    render(<ExportButton results={results} fileName="sales.csv" />);
    expect(screen.getByRole('button', { name: /Download results as CSV/ })).toBeEnabled();
  });

  it('states how skipped rows are handled', () => {
    render(<ExportButton results={results} fileName="sales.csv" />);
    expect(
      screen.getByText(/skipped while parsing the file are not in the table/),
    ).toBeInTheDocument();
  });

  it('downloads a CSV built from the same rows the table renders', async () => {
    const clicked: { anchor: HTMLAnchorElement | null } = { anchor: null };
    vi.spyOn(HTMLElement.prototype, 'click').mockImplementation(function (
      this: HTMLElement,
    ) {
      clicked.anchor = this as HTMLAnchorElement;
    });

    render(<ExportButton results={results} fileName="sales.csv" />);
    fireEvent.click(screen.getByRole('button', { name: /Download results as CSV/ }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0];
    const text = await readBlobText(blob);

    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain('date,amount,quantity,region,notes,Anomaly Score,Status');
    expect(text).toContain('2024-01-02,,7,south,pallet,0.9123,Anomaly');
    expect(clicked.anchor?.download).toMatch(/^sales_anomalies_\d{8}-\d{6}\.csv$/);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock');
  });
});
