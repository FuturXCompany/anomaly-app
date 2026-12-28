interface ErrorMessageProps {
  error: { code: string; message: string } | null;
  id?: string;
}

/**
 * An error shown next to the control that caused it. The word "Error" and the
 * icon mean the message is never conveyed by colour alone.
 */
export function ErrorMessage({ error, id }: ErrorMessageProps) {
  if (!error) return null;
  return (
    <p className="error-message" id={id} data-error-code={error.code}>
      <span className="error-icon" aria-hidden="true">
        {'\u26a0'}
      </span>
      <span className="error-label">Error:</span> {error.message}
    </p>
  );
}
