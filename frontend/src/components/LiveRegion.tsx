interface LiveRegionProps {
  message: string;
  error: string;
}

/**
 * Two live regions: a polite one for status and an assertive one for errors, so
 * upload results, detection completion and errors reach screen readers.
 */
export function LiveRegion({ message, error }: LiveRegionProps) {
  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {message}
      </div>
      <div className="visually-hidden" role="alert" aria-live="assertive" aria-atomic="true">
        {error}
      </div>
    </>
  );
}
