import type {
  ApiErrorEnvelope,
  AppConfig,
  DatasetPreview,
  DetectionResult,
  DetectRequest,
} from './types';

const GENERIC_ERROR_MESSAGE = 'The request failed unexpectedly. Try again.';
const NETWORK_ERROR_MESSAGE =
  'The request could not reach the server. Check your connection and try again.';

/** An error carrying the documented error envelope. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = (value as { error?: unknown }).error;
  if (typeof candidate !== 'object' || candidate === null) return false;
  const error = candidate as { code?: unknown; message?: unknown };
  return typeof error.code === 'string' && typeof error.message === 'string';
}

function envelopeToError(status: number, body: unknown): ApiError {
  if (isErrorEnvelope(body)) {
    return new ApiError(
      status,
      body.error.code,
      body.error.message,
      body.error.details ?? {},
    );
  }
  return new ApiError(status, 'internal_error', GENERIC_ERROR_MESSAGE, {});
}

async function readError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return envelopeToError(response.status, body);
}

/** Reads the limits and defaults the interface must not duplicate. */
export async function getConfig(): Promise<AppConfig> {
  let response: Response;
  try {
    response = await fetch('/api/config', { headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError(0, 'network_error', NETWORK_ERROR_MESSAGE, {});
  }
  if (!response.ok) throw await readError(response);
  return (await response.json()) as AppConfig;
}

/** Discards a stored dataset. Best effort: a failure is never shown to the user. */
export async function deleteDataset(datasetId: string): Promise<void> {
  try {
    await fetch(`/api/datasets/${encodeURIComponent(datasetId)}`, { method: 'DELETE' });
  } catch {
    // The dataset expires on its own; nothing to report.
  }
}

/** Runs detection on a stored dataset. */
export async function runDetection(request: DetectRequest): Promise<DetectionResult> {
  let response: Response;
  try {
    response = await fetch('/api/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
    });
  } catch {
    throw new ApiError(0, 'network_error', NETWORK_ERROR_MESSAGE, {});
  }
  if (!response.ok) throw await readError(response);
  return (await response.json()) as DetectionResult;
}

/**
 * Uploads a CSV as multipart/form-data. XMLHttpRequest is used instead of fetch
 * because only XHR reports upload progress.
 */
export function uploadDataset(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<DatasetPreview> {
  return new Promise<DatasetPreview>((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/datasets');
    xhr.responseType = 'text';
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (!onProgress || !event.lengthComputable || event.total <= 0) return;
      onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };

    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body !== null) {
        onProgress?.(100);
        resolve(body as DatasetPreview);
        return;
      }
      reject(envelopeToError(xhr.status, body));
    };

    xhr.onerror = () => reject(new ApiError(0, 'network_error', NETWORK_ERROR_MESSAGE, {}));
    xhr.onabort = () => reject(new ApiError(0, 'network_error', NETWORK_ERROR_MESSAGE, {}));

    xhr.send(form);
  });
}
