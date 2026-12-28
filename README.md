# anomaly-app

Upload a CSV dataset, run unsupervised anomaly detection on the numeric columns you choose, and
inspect the flagged rows in an interactive chart and a filterable table. The processed dataset
downloads as a CSV file.

The server serves the web interface and the JSON API from the same origin on port `8000`, and the
product is packaged as one container image. It needs no credentials, no external services and no
database.

## How it works

1. **Upload** a `.csv` file by dropping it on the page or picking it with the file dialog.
2. **Preview** what was read: row count, every column with its type and missing-value count, the
   first rows, and any warnings about the file.
3. **Choose** the numeric columns to analyse and, optionally, the sensitivity.
4. **Run detection.** Every row gets an anomaly score and a status of `Normal` or `Anomaly`.
5. **Read** the summary metrics, the chart and the results table.
6. **Export** the results as a CSV file.

## Requirements

- Python 3.11 or newer
- Node.js 20 or newer (only for the web interface)
- Docker (only for the container image)

## Run locally

### Backend (API on http://localhost:8000)

```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt -r backend/requirements-dev.txt
backend/.venv/bin/uvicorn app.main:app --reload --port 8000 --app-dir backend
```

### Frontend (dev server on http://localhost:5173, proxies `/api` to port 8000)

```bash
cd frontend && npm ci && npm run dev
```

### Container image (http://localhost:8000 on the published port)

The product ships as a single image that serves the web interface and the API from one origin on
port `8000`. The image is built from the `Dockerfile` at the repository root: the `ci` check builds
it and starts it, and the release workflow builds, publishes and starts it, waiting for its
`HEALTHCHECK` to report healthy. While the repository has no `Dockerfile`, those workflow steps are
skipped and no image is built, so the two local commands above are how the product runs. The image
contents and runtime configuration are described in [docs/architecture.md](docs/architecture.md).

## Run the tests

```bash
bash scripts/test
```

`scripts/test` runs every test of the project and exits non-zero when one fails: the backend
pytest suite, then the frontend type check, unit tests and production build, then the end-to-end
tests. The tests make no network calls and need no external services.

To run only the backend suite:

```bash
backend/.venv/bin/python -m pytest
```

## Expected CSV format

| Rule | Value |
| --- | --- |
| File extension | `.csv` (case-insensitive). The `Content-Type` header is ignored. |
| Maximum file size | 10 MiB (10,485,760 bytes) |
| Maximum data rows | 50,000 (header excluded) |
| Maximum columns | 200 |
| Encoding | UTF-8 (a byte-order mark is stripped), then UTF-8, then Windows-1252. The encoding used is reported. |
| Line endings | `\n`, `\r\n` and `\r` are all accepted. |
| Delimiter | Detected from `,` `;` tab and `|`. The delimiter used is reported. |
| Header | The first non-empty row supplies the column names. |

- **Column names** are kept exactly as they appear in the file, including spaces, punctuation and
  non-ASCII characters. An empty name becomes `column_<n>`; a duplicate name gets `_2`, `_3`, …
  appended. Both cases are reported as a warning.
- **Quoting** follows RFC 4180: a field containing the delimiter, a double quote or a line break
  must be wrapped in double quotes, and a double quote inside a quoted field is written twice.
- **A single-column file** is accepted when it is a consistent one-column table; it is reported
  with an empty delimiter and a `single_column` warning.
- **Completely empty lines** are ignored and are not counted as data rows.

### Which columns are used for analysis

Each column is typed as `numeric`, `datetime` or `text`:

- `numeric` — at least 80 % of its non-missing values parse as a number, and it has at least one
  non-missing value. A sign, a decimal point and an exponent are allowed; thousands separators are
  not.
- `datetime` — not numeric, and at least 80 % of its non-missing values parse as a date or time.
- `text` — everything else.

**Only `numeric` columns can be selected for detection.** `datetime` columns are offered as the
x-axis of the time-series chart view. `text` columns are shown but never modelled.

### Missing values

A field is missing when its trimmed value is empty or one of
`NA`, `N/A`, `NaN`, `nan`, `null`, `NULL`, `None`, `-`, `?` (case-insensitive). Missing values are
never a reason to reject a file. When detection runs, a missing numeric value is replaced by the
median of its column over the analysed rows; rows are never dropped.

A value that does not parse as a number inside a numeric column is treated as missing and reported
in a `non_numeric_values` warning.

### Malformed rows

A malformed row never aborts an upload that has a valid structure:

| Situation | Handling | Reported as |
| --- | --- | --- |
| Fewer fields than the header | Padded with empty fields, row kept | `repaired_rows` |
| More fields than the header | Extra fields dropped, row kept | `repaired_rows` |
| A row that cannot be parsed (at most 10 % of the lines) | Row dropped | `skipped_rows` |

Repaired rows stay in the dataset and appear in the preview, the results table and the export.
Skipped rows are absent from all three. Above 10 % unparseable lines the whole file is refused with
`csv_parse_error` and `details.reason = "broken_quoting"`.

## Sensitivity

The sensitivity parameter is the expected proportion of anomalies (the model's `contamination`).

| | |
| --- | --- |
| Default | `0.05` |
| Valid range | `0.001` to `0.5` |
| Step | `0.001` |

Raising it flags more rows; lowering it flags fewer. A value outside the range, or a non-numeric
value, is rejected with a message stating the accepted range.

## The detection model

- Missing values are imputed with the column median, then the selected columns are scaled with
  `StandardScaler`.
- `IsolationForest(n_estimators=200, max_samples="auto", contamination=<sensitivity>,
  random_state=42, n_jobs=1)` is fitted on the scaled matrix.
- The raw score is `-model.score_samples(X_scaled)`; higher means more anomalous. Scores are
  normalised to `[0, 1]` and rounded to 4 decimals: `1.0` is the most anomalous row of the run,
  `0.0` the least.
- The status comes from `model.predict`: `-1` is `Anomaly`, `1` is `Normal`.

Detection is deterministic: the same dataset, columns and sensitivity always produce identical
scores and statuses. **Scores are comparable only within one run**, never across runs or datasets.

## Walk through the flow

1. **Upload.** Drop a `.csv` file on the upload area or press *Choose file*. The file's extension
   and size are checked in the browser before it is sent; whether the file can be read as CSV is
   decided by the server, which answers with a message saying what is wrong. A file that cannot be
   read as CSV shows an error next to the upload control and the page stays usable for another
   file.
2. **Preview.** The preview shows the number of data rows, every column in file order with a
   `numeric` / `datetime` / `text` badge and a missing-value count, the first 5 rows, and the
   warnings. If the file has no numeric column, the preview says so and detection cannot run.
3. **Choose columns.** Tick the numeric columns to analyse. The first 10 numeric columns are
   selected by default; you may select more. Non-numeric columns are shown but disabled.
4. **Set the sensitivity** (optional) and press *Run detection*.
5. **Read the results.** The summary shows the rows analysed, the number of anomalies, the
   percentage of anomalies and the threshold score. The chart plots the data with normal points
   and anomaly points distinguished by colour and marker shape, with a legend, zoom, pan, a reset
   button and a hover tooltip showing the row's values, its anomaly score and its status. The
   table lists every original column plus `Anomaly Score` and `Status`, and can be filtered by
   status, sorted by any column and paged.
6. **Export.** Press *Download results as CSV* to save the results. The file contains every
   original column plus `Anomaly Score` and `Status`, in the same order as the table, with the
   same 4-decimal scores. The file name is `<original name>_anomalies_<YYYYMMDD-HHmmss>.csv`.

## API summary

Base path `/api`. All bodies are JSON except the upload, which is `multipart/form-data`. JSON
responses over 1 KiB are gzipped when the client sends `Accept-Encoding: gzip`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | `{"status": "ok", "version": "0.1.0"}`. Used by the container health check. |
| `GET` | `/api/config` | Every limit and default, so the interface never duplicates them. |
| `POST` | `/api/datasets` | Upload a CSV as the multipart part `file`; returns the preview and a `dataset_id`. |
| `DELETE` | `/api/datasets/{id}` | Discard a dataset. `204 No Content`. |
| `POST` | `/api/detect` | Run detection on a stored dataset. |

### `POST /api/detect`

```json
{ "dataset_id": "9f1c2b7e4a5d4c8e9b0a1f2d3c4b5a69", "columns": ["amount", "quantity"], "contamination": 0.05 }
```

`contamination` is optional and defaults to `0.05`. The response is self-contained: it carries
every row of the dataset with all original columns, its score and its status, so the chart, the
table and the export all read from it and a run never has to be repeated.

### Errors

Every non-2xx response has the same shape:

```json
{ "error": { "code": "file_too_large", "message": "The file is 13,000,000 bytes (12.4 MiB); the largest accepted file is 10 MiB (10,485,760 bytes).", "details": { "size_bytes": 13000000, "max_file_size_bytes": 10485760 } } }
```

`message` is a complete sentence that can be shown to the user as-is. The full list of codes is in
[docs/architecture.md](docs/architecture.md).

## Limits

| Limit | Value |
| --- | --- |
| Upload size | 10 MiB (10,485,760 bytes) |
| Data rows in a file | 50,000 |
| Columns in a file | 200 |
| Minimum rows for detection | 10 |
| Sensitivity | `0.001` – `0.5`, default `0.05` |
| Detection response cells (`rows × columns`) | 1,000,000 |
| Datasets held in memory | 8, least-recently-used evicted |
| Dataset lifetime | 60 minutes |

## Known limitations

- Only numeric columns are analysed; `text` and `datetime` columns are shown but never modelled.
- There is no labelled evaluation: with no ground truth, no precision or recall is reported.
- One file at a time. Datasets live in process memory for 60 minutes and are lost when the server
  restarts.
- The server runs as a single process, so the dataset store is not shared across replicas.
- Scores are comparable only within one run, never across runs or datasets.
- A dataset larger than 1,000,000 cells (`rows × columns`) cannot be analysed, because the
  detection response carries every row with all original columns. 50,000 rows is detectable up to
  20 columns; 200 columns up to 5,000 rows.

## Example dataset

[`examples/sample.csv`](examples/sample.csv) is a 40-row sales extract with five columns: a date
column, two numeric columns (`amount`, `quantity`), two text columns (`region`, `notes`), two
missing values and a few obvious outliers. Upload it to try the whole flow; the backend test suite
uploads this file and runs detection on it.

## CI/CD

- Every pull request runs the `ci` check, which runs `bash scripts/test`. When the repository has a
  `Dockerfile` at its root, the same check also builds the container image and waits for the
  container to become healthy; without one those two steps are skipped, so the check runs the test
  suite only. `main` accepts changes only through reviewed pull requests with a green `ci` check.
- Publishing a release builds the image from that `Dockerfile`, pushes
  `ghcr.io/futurxcompany/anomaly-app:<tag>` and `:latest`, then starts the published image and
  waits for its health check to report healthy. Without a `Dockerfile` in the repository the
  release publishes no image.
