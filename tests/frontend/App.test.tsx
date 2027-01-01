import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../frontend/src/App';
import { config, dataset, results } from './fixtures';

const api = vi.hoisted(() => ({
  getConfig: vi.fn(),
  uploadDataset: vi.fn(),
  runDetection: vi.fn(),
  deleteDataset: vi.fn(),
}));

vi.mock('plotly.js-dist-min', () => ({
  default: { relayout: vi.fn(() => Promise.resolve()) },
}));

vi.mock('react-plotly.js/factory', () => ({
  default: () => () => null,
}));

vi.mock('../../frontend/src/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../frontend/src/api/client')>();
  return {
    ...actual,
    getConfig: api.getConfig,
    uploadDataset: api.uploadDataset,
    runDetection: api.runDetection,
    deleteDataset: api.deleteDataset,
  };
});

function csvFile(name = 'sales.csv') {
  return new File(['date,amount\n2024-01-01,12.5\n'], name, { type: 'text/csv' });
}

/** Renders the app and uploads the fixture dataset through the file input. */
async function renderAppWithDataset() {
  render(<App />);
  await waitFor(() => expect(api.getConfig).toHaveBeenCalled());

  fireEvent.change(screen.getByLabelText('Choose file'), {
    target: { files: [csvFile()] },
  });

  // The preview and the column selector appear once the upload resolves.
  const amount = await screen.findByLabelText('amount');
  return { amount, quantity: screen.getByLabelText('quantity') };
}

beforeEach(() => {
  api.getConfig.mockReset().mockResolvedValue(config);
  api.uploadDataset.mockReset().mockResolvedValue(dataset);
  api.runDetection.mockReset().mockResolvedValue(results);
  api.deleteDataset.mockReset().mockResolvedValue(undefined);
});

describe('App', () => {
  it('asks for at least one numeric column when Run detection is pressed with nothing selected', async () => {
    const { amount, quantity } = await renderAppWithDataset();

    // The first numeric columns are selected by default.
    expect(amount).toBeChecked();
    expect(quantity).toBeChecked();

    fireEvent.click(amount);
    fireEvent.click(quantity);
    expect(amount).not.toBeChecked();
    expect(quantity).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Run detection' }));

    await waitFor(() => {
      expect(document.querySelector('[data-error-code="no_columns_selected"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-error-code="no_columns_selected"]')).toHaveTextContent(
      'Select at least one numeric column to analyse.',
    );
    expect(api.runDetection).not.toHaveBeenCalled();
  });

  it('runs detection on the selected columns and shows the results', async () => {
    await renderAppWithDataset();

    fireEvent.click(screen.getByRole('button', { name: 'Run detection' }));

    await waitFor(() => expect(api.runDetection).toHaveBeenCalledTimes(1));
    expect(api.runDetection).toHaveBeenCalledWith({
      dataset_id: 'ds-1',
      columns: ['amount', 'quantity'],
      contamination: 0.05,
    });

    expect(
      await screen.findByText('Showing 1\u201312 of 12 matching rows (12 total)'),
    ).toBeInTheDocument();
  });
});
