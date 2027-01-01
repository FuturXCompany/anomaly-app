import { fireEvent, render, screen } from '@testing-library/react';
import { SensitivityControl } from '../../frontend/src/components/SensitivityControl';
import type { AppConfig } from '../../frontend/src/api/types';
import { config } from './fixtures';

/** A configuration with different bounds, so the values must come from it. */
const customConfig: AppConfig = {
  ...config,
  contamination: { default: 0.1, min: 0.01, max: 0.25, step: 0.01 },
};

interface Options {
  value?: number;
  appConfig?: AppConfig;
  disabled?: boolean;
}

function renderControl(options: Options = {}) {
  const onChange = vi.fn();
  render(
    <SensitivityControl
      value={options.value ?? (options.appConfig ?? config).contamination.default}
      config={options.appConfig ?? config}
      disabled={options.disabled ?? false}
      onChange={onChange}
    />,
  );
  return { onChange };
}

function numberInput() {
  return screen.getByLabelText(
    'Sensitivity (expected proportion of anomalies)',
  ) as HTMLInputElement;
}

function rangeInput() {
  return screen.getByLabelText('Sensitivity slider') as HTMLInputElement;
}

describe('SensitivityControl', () => {
  it('takes the default, minimum, maximum and step from the configuration', () => {
    renderControl({ appConfig: customConfig });

    const number = numberInput();
    expect(number).toHaveAttribute('type', 'number');
    expect(number.value).toBe('0.1');
    expect(number).toHaveAttribute('min', '0.01');
    expect(number).toHaveAttribute('max', '0.25');
    expect(number).toHaveAttribute('step', '0.01');

    const range = rangeInput();
    expect(range).toHaveAttribute('type', 'range');
    expect(range.value).toBe('0.1');
    expect(range).toHaveAttribute('min', '0.01');
    expect(range).toHaveAttribute('max', '0.25');
    expect(range).toHaveAttribute('step', '0.01');
  });

  it('uses the documented range with the default configuration', () => {
    renderControl();
    expect(numberInput().value).toBe('0.05');
    expect(numberInput()).toHaveAttribute('min', '0.001');
    expect(numberInput()).toHaveAttribute('max', '0.5');
    expect(numberInput()).toHaveAttribute('step', '0.001');
    expect(rangeInput()).toHaveAttribute('min', '0.001');
    expect(rangeInput()).toHaveAttribute('max', '0.5');
    expect(rangeInput()).toHaveAttribute('step', '0.001');
  });

  it('shows the help text and points both inputs at it', () => {
    renderControl();
    const help = screen.getByText(/Expected proportion of anomalies\. Raising it flags more rows/);
    expect(help).toHaveTextContent(
      'Expected proportion of anomalies. Raising it flags more rows; lowering it flags fewer.',
    );
    expect(help).toHaveAttribute('id', 'contamination-help');
    expect(numberInput()).toHaveAttribute('aria-describedby', 'contamination-help');
    expect(rangeInput()).toHaveAttribute('aria-describedby', 'contamination-help');
  });

  it('reports the valid range and the default in the help text', () => {
    renderControl({ appConfig: customConfig });
    const help = screen.getByText(/Valid range/);
    expect(help).toHaveTextContent('Valid range 0.01 to 0.25; default 0.1.');
  });

  it('reports a typed value', () => {
    const { onChange } = renderControl();
    fireEvent.change(numberInput(), { target: { value: '0.2' } });
    expect(onChange).toHaveBeenCalledWith(0.2);
  });

  it('reports a value chosen with the slider', () => {
    const { onChange } = renderControl();
    fireEvent.change(rangeInput(), { target: { value: '0.15' } });
    expect(onChange).toHaveBeenCalledWith(0.15);
  });

  it('ignores an empty number field instead of reporting zero', () => {
    const { onChange } = renderControl();
    fireEvent.change(numberInput(), { target: { value: '' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('disables both inputs while detection is running', () => {
    renderControl({ disabled: true });
    expect(numberInput()).toBeDisabled();
    expect(rangeInput()).toBeDisabled();
  });
});
