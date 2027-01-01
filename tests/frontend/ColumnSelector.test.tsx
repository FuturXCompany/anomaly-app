import { fireEvent, render, screen } from '@testing-library/react';
import { ColumnSelector } from '../../frontend/src/components/ColumnSelector';
import type { DatasetPreview } from '../../frontend/src/api/types';
import { dataset } from './fixtures';

function datasetWithNumericColumns(count: number): DatasetPreview {
  const columns = Array.from({ length: count }, (_, index) => ({
    index,
    name: `num_${index + 1}`,
    type: 'numeric' as const,
    missing_count: 0,
    sample_values: ['1'],
  }));
  return {
    ...dataset,
    column_count: count,
    columns,
    numeric_columns: columns.map((column) => column.name),
    datetime_columns: [],
  };
}

describe('ColumnSelector', () => {
  it('renders one checkbox per column', () => {
    render(
      <ColumnSelector
        dataset={dataset}
        selected={['amount', 'quantity']}
        maxDefault={10}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
    expect(screen.getByLabelText('amount')).toBeChecked();
    expect(screen.getByLabelText('quantity')).toBeChecked();
  });

  it('disables the non-numeric columns and says why', () => {
    render(
      <ColumnSelector
        dataset={dataset}
        selected={['amount']}
        maxDefault={10}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('date')).toBeDisabled();
    expect(screen.getByLabelText('region')).toBeDisabled();
    expect(screen.getByLabelText('notes')).toBeDisabled();
    expect(screen.getByLabelText('amount')).toBeEnabled();
    expect(screen.getAllByText('not numeric \u2014 cannot be analysed')).toHaveLength(3);
  });

  it('reports the toggled column', () => {
    const onToggle = vi.fn();
    render(
      <ColumnSelector
        dataset={dataset}
        selected={['amount']}
        maxDefault={10}
        onToggle={onToggle}
      />,
    );
    fireEvent.click(screen.getByLabelText('quantity'));
    expect(onToggle).toHaveBeenCalledWith('quantity');
  });

  it('explains the default selection when there are more than 10 numeric columns', () => {
    render(
      <ColumnSelector
        dataset={datasetWithNumericColumns(12)}
        selected={[]}
        maxDefault={10}
        onToggle={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        'The first 10 numeric columns are selected by default; you can select more.',
      ),
    ).toBeInTheDocument();
  });

  it('does not show that note when there are 10 numeric columns or fewer', () => {
    render(
      <ColumnSelector
        dataset={dataset}
        selected={[]}
        maxDefault={10}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.queryByText(/selected by default/)).not.toBeInTheDocument();
  });
});
