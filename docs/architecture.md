# Architecture

`anomaly-app` is a single-page web application where a user uploads their own CSV dataset,
runs an unsupervised anomaly detection model on the numeric columns they choose, and inspects
the flagged rows in an interactive chart and a filterable table. The processed dataset can be
downloaded as a CSV file.

The product is one container image that serves the built web interface and the JSON API from
the same origin on port `8000`. It needs no credentials, no external services and no database.

This document is the single, complete description of the system: stack, layout, API contract,
data rules, algorithm, frontend structure, deployment and tests.

---

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Backend language | **Python 3.11** | The detection work is Python-native; the whole backend is one language. |
| Backend framework | **FastAPI 0.111+** with **uvicorn** | Typed request/response models (Pydantic v2) that double as the API contract, automatic 422 validation, and a single process that can also serve the static frontend. `GZipMiddleware` (stdlib-level Starlette middleware, no extra dependency) compresses JSON responses over 1 KiB, which keeps the detection response small over the wire. |
| CSV parsing | **pandas 2.x** (`read_csv`) + the stdlib `csv` module for sniffing | Handles BOM, CRLF, quoting and delimiter sniffing correctly; pandas is already a scikit-learn dependency. |
| ML | **scikit-learn 1.4+** — `IsolationForest` + `StandardScaler` | Unsupervised, no labelled data, no training step for the user, deterministic with a fixed `random_state`, and fast enough for 10,000 rows in a few seconds. |
| Backend tests | **pytest** + `fastapi.testclient` | No network, no external services; the app is exercised in-process. |
| Frontend language | **TypeScript 5** | The API contract is mirrored in `frontend/src/api/types.ts`; type errors are caught by `tsc --noEmit` in CI. |
| Frontend framework | **React 18 + Vite 5** | Fast dev server with an `/api` proxy, small production bundle, and the most familiar option for building a stateful single-page flow. |
| Charting | **Plotly.js** (`plotly.js-dist-min`, self-hosted) via **react-plotly.js** | Gives zoom, pan, reset, hover tooltips, legend toggling and WebGL (`scattergl`) rendering for 10,000 points out of the box — all of which the chart requirements demand. Bundled locally, never loaded from a CDN. |
| Frontend tests | **Vitest** + **@testing-library/react** + jsdom | Same Vite pipeline, no browser needed, runs offline. |
| Styling | **Plain CSS** (`frontend/src/styles.css`), CSS custom properties, no UI kit | Keeps the bundle small and makes WCAG 2.1 AA contrast and the 360 px layout explicit rather than inherited from a component library. |
| Packaging | **Docker** multi-stage build, single image, port `8000` | One artefact serves UI + API on one origin; CI builds it and waits for its `HEALTHCHECK`. |
| CI/CD | Existing `.github/workflows/ci.yml` and `cd.yml` | `scripts/test` is the single entry point; releases push `ghcr.io/futurxcompany/anomaly-app`. |

No other major technology is introduced without updating this document first.

---

## Repository layout

```
anomaly-app/
├── README.md                      # user + maintainer documentation (issue #1)
├── docs/
│   └── architecture.md            # this file
├── Dockerfile                     # multi-stage: build frontend, then serve it with the API
├── .dockerignore
├── scripts/
│   └── test                       # runs every test of the project; exits non-zero on failure
├── backend/                       # backend work happens here
│   ├── requirements.txt           # runtime dependencies (pinned)
│   ├── requirements-dev.txt       # pytest, httpx
│   └── app/
│       ├── __init__.py
│       ├── main.py                # FastAPI app, routers, static mount, error handlers
│       ├── config.py              # limits, defaults, constants
│       ├── errors.py              # ApiError + exception handlers -> error envelope
│       ├── schemas.py             # Pydantic request/response models
│       ├── csv_parser.py          # decode, sniff, parse, type columns, build warnings
│       ├── store.py               # in-memory dataset store (TTL + LRU)
│       ├── detector.py            # preprocessing + IsolationForest + scoring
│       └── routers/
│           ├── __init__.py
│           ├── health.py          # GET /api/health
│           ├── config.py          # GET /api/config
│           ├── datasets.py        # POST /api/datasets, DELETE /api/datasets/{id}
│           └── detect.py          # POST /api/detect
├── frontend/                      # frontend work happens here
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig.json
│   ├── vite.config.ts             # dev proxy /api -> http://localhost:8000
│   ├── vitest.config.ts           # root = repo root, include tests/frontend/**
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx                # layout + orchestration
│       ├── styles.css
│       ├── api/
│       │   ├── client.ts          # typed fetch/XHR wrappers
│       │   └── types.ts           # mirrors the API contract
│       ├── state/
│       │   ├── types.ts           # AppState, Action
│       │   └── reducer.ts         # pure reducer + selectors
│       ├── lib/
│       │   ├── csv.ts             # RFC 4180 serialiser + download trigger
│       │   ├── format.ts          # score/percentage formatting
│       │   └── chart.ts           # Plotly trace/layout + customdata/hovertemplate builders
│       └── components/
│           ├── UploadPanel.tsx
│           ├── PreviewPanel.tsx
│           ├── ColumnSelector.tsx
│           ├── SensitivityControl.tsx
│           ├── SummaryMetrics.tsx
│           ├── AnomalyChart.tsx
│           ├── ResultsTable.tsx
│           ├── ExportButton.tsx
│           ├── ErrorMessage.tsx
│           └── LiveRegion.tsx
├── tests/                         # every test lives under tests/
│   ├── backend/
│   │   ├── conftest.py
│   │   ├── test_health.py
│   │   ├── test_csv_parser.py
│   │   ├── test_datasets_api.py
│   │   ├── test_detect_api.py
│   │   └── test_detector.py
│   ├── frontend/
│   │   ├── setup.ts
│   │   ├── reducer.test.ts
│   │   ├── csv.test.ts
│   │   ├── format.test.ts
│   │   ├── chart.test.ts
│   │   ├── UploadPanel.test.tsx
│   │   ├── ResultsTable.test.tsx
│   │   └── AnomalyChart.test.tsx
│   └── e2e/
│       └── test_served_app.py     # serves the built frontend + API in-process
├── examples/
│   └── sample.csv                 # small example dataset, verified end to end
└── pytest.ini                     # testpaths = tests/backend, pythonpath = backend
```

Backend and frontend work never touch the same files: the backend owns `backend/` and
`tests/backend/`, the frontend owns `frontend/` and `tests/frontend/`. `tests/e2e/` and
`scripts/test` are shared and change only when the contract changes.

---

## Backend

### Modules

- **`config.py`** — every limit and default in one place (see *Limits* below).
- **`errors.py`** — `ApiError(status_code, code, message, details)` and handlers that render the
  error envelope. A handler for `RequestValidationError` converts FastAPI's default 422 body into
  the same envelope, so **every** non-2xx response has one shape.
- **`csv_parser.py`** — pure functions: `decode(bytes) -> (text, encoding)`,
  `sniff_delimiter(text) -> str` (`""` when the file is a consistent single-column table),
  `parse(text, delimiter) -> ParsedCsv`. No FastAPI imports, so it is unit-testable on its own.
- **`store.py`** — `DatasetStore`: `put(dataset) -> dataset_id`, `get(dataset_id) -> Dataset | None`,
  `delete(dataset_id)`. Holds at most **8** datasets, evicts least-recently-used, and expires
  entries after **60 minutes**. In-process memory only: the server runs with **one** uvicorn
  worker (`--workers 1`), which is what makes the store consistent.
- **`detector.py`** — `detect(matrix, columns, contamination) -> DetectionResult`. Pure numpy /
  scikit-learn, no FastAPI imports.
- **`main.py`** — creates the app, adds `GZipMiddleware(minimum_size=1024)`, registers routers
  under `/api`, mounts the built frontend (`frontend/dist`, or `/app/static` in the image) at `/`
  with an SPA fallback to `index.html`, and registers the error handlers.

### Static serving

`main.py` mounts the API first, then serves the SPA:

- `GET /api/*` → API routers.
- `GET /assets/*` → hashed Vite assets, `Cache-Control: public, max-age=31536000, immutable`.
- Any other `GET` that does not start with `/api` → `index.html` with `Cache-Control: no-cache`.
- Unknown `/api/*` paths return the error envelope with status `404` and code `not_found`
  (never `index.html`).

If the static directory is missing (backend-only development), the app still starts and `/`
returns `404` with code `frontend_not_built`; the API works normally.

---

## CSV parsing and validation rules

These rules are the contract for `csv_parser.py` and are surfaced to the user as warnings.

**Accepted input**

| Rule | Value |
| --- | --- |
| File extension | `.csv` (case-insensitive). The `Content-Type` header is ignored. |
| Maximum file size | **10 MiB** (`10 485 760` bytes) |
| Maximum data rows | **50 000** (header excluded) |
| Maximum columns | **200** |
| Encoding | Try `utf-8-sig` (strips a UTF-8 BOM), then `utf-8`, then `cp1252`. The encoding used is reported. |
| Line endings | `\n`, `\r\n` and `\r` are all accepted (the file is read with `newline=''`). |
| Delimiter | Sniffed from the first 64 KiB among `,`, `;`, `\t`, `|`. See *Delimiter detection* below. The delimiter used is reported. |
| Header | The first non-empty row is the header and supplies the column names. |

### Order of checks

The first failing check is the response; later checks do not run.

1. `file` part present → `400 missing_file`
2. extension is `.csv` → `415 unsupported_file_type`
3. size ≤ 10 MiB → `413 file_too_large`
4. size > 0 bytes → `422 empty_file`
5. decodable with one of the accepted encodings → `422 csv_parse_error` (`reason: undecodable`)
6. a delimiter is detected, or the file is a consistent single-column table →
   `422 csv_parse_error` (`reason: no_delimiter`)
7. the header row parses → `422 csv_parse_error` (`reason: broken_header`); then
   ≤ 200 columns → `422 too_many_columns`
8. the data rows parse → `422 csv_parse_error` (`reason: broken_quoting`)
9. at least one data row survives → `422 empty_file`; at most 50 000 → `422 too_many_rows`

### `csv_parse_error`: when the whole file is refused

`csv_parse_error` is a **structural** failure: the file as a whole cannot be read as a CSV table.
It is returned in exactly these four cases, never for an individual malformed row, and is
reported in `details.reason`:

| `reason` | Condition |
| --- | --- |
| `undecodable` | The bytes are not valid `utf-8-sig`, `utf-8` or `cp1252`. |
| `no_delimiter` | None of `,` `;` `\t` `|` produces a consistent table (see below) and the file is not a consistent single-column table. |
| `broken_header` | The header row itself raises `csv.Error`, for example an unterminated `"`. |
| `broken_quoting` | More than **10 %** of the non-empty lines raise `csv.Error`. |

On `csv_parse_error` no dataset is created and no `dataset_id` is returned; the page stays on
the upload step and accepts another file (issue #9).

### Malformed rows: repaired or skipped, never fatal

A malformed **row** never aborts an upload that has a valid structure. It is handled inside the
dataset and reported as a warning; the response is still `201`:

| Situation | Handling | Reported as |
| --- | --- | --- |
| Fewer fields than the header | Padded with empty fields, row kept | `repaired_rows` |
| More fields than the header | Extra fields dropped, row kept | `repaired_rows` |
| A row raises `csv.Error` (at most 10 % of lines) | Row dropped, not in the dataset | `skipped_rows` |
| Value does not parse as a number inside a numeric column | Treated as missing | `non_numeric_values` |
| Value is empty or a missing-value token | Treated as missing | `missing_values` |

The boundary is therefore purely quantitative: **up to and including 10 % of the non-empty
lines may fail to parse and are skipped row by row; above 10 % the file is refused with
`csv_parse_error` / `broken_quoting`.** A row that merges with the next one because of a broken
quote still parses as one row whose field count differs from the header, so it is repaired as
in the table above.

### Delimiter detection

A candidate delimiter (`,`, `;`, `\t`, `|`) qualifies when

- it appears in the header row, and
- the field count it produces on the header row equals the modal field count of at least **90 %**
  of the sampled non-empty rows.

The sample is the first 64 KiB of the decoded text (the whole file when smaller). If several
candidates qualify, the one with the highest share of consistent rows wins; ties are broken in the
order `,`, `;`, `\t`, `|`.

If no candidate qualifies, the file is still accepted **only** as a consistent single-column
table: none of the four candidate characters occurs anywhere in the sample, the header row has
exactly one field, every non-empty line parses to exactly one field without `csv.Error`, and at
least one data row exists. Such a file is reported with `"delimiter": ""` and a `single_column`
warning (issue #6). Anything else is `422 csv_parse_error` / `no_delimiter` (issue #9).

### Column names

- Names are kept **exactly as they appear in the file** (spaces, punctuation and non-ASCII
  characters preserved). Only a UTF-8 BOM is removed.
- An empty name becomes `column_<n>` where `<n>` is the 1-based column position.
- A duplicate name gets `_2`, `_3`, … appended (first occurrence keeps the original).
- Both cases emit a `renamed_columns` warning listing the final names.

### Rows

- A completely empty line is ignored and is not counted as a data row.
- Repaired rows stay in the dataset and appear in the preview, the results table and the export.
  Skipped rows are absent from all three. The UI states this next to the download control.
- `row_index` is the 0-based position of a row in the parsed dataset (after empty lines and
  skipped rows are removed). It is stable and is what the table, chart and export order by.

### Missing values

A field is *missing* when its trimmed value is empty or one of
`NA`, `N/A`, `NaN`, `nan`, `null`, `NULL`, `None`, `-`, `?` (case-insensitive).
Missing values are never a reason to reject a file.

### Column typing

Each column gets exactly one `type`:

1. `numeric` — at least **80 %** of its non-missing values parse as a float (after trimming
   whitespace; `+`/`-`, decimal point and exponent are allowed; thousands separators are not),
   and it has at least one non-missing value. Values that do not parse are treated as missing and
   reported in a `non_numeric_values` warning.
2. `datetime` — not numeric, and at least **80 %** of its non-missing values parse with
   `pandas.to_datetime(..., errors="coerce")`.
3. `text` — everything else.

Only `numeric` columns can be selected for detection. `datetime` columns are offered as the
x-axis of the time-series chart view.

### Warnings

`warnings` is a list of objects, each with `code`, `message` (a full sentence shown to the user),
`count`, and either `columns` or `row_indexes`. Example messages:

| `code` | Example `message` | Meaning |
| --- | --- | --- |
| `missing_values` | "4 values are missing in 2 columns (amount, notes); missing numeric values are imputed with the column median when detection runs." | Missing values found. |
| `repaired_rows` | "2 rows had a different number of fields than the header and were repaired (row 17: 2 fields added, row 42: 1 field dropped)." | Rows repaired as described above. |
| `skipped_rows` | "1 row could not be parsed and was left out of the dataset (row 43)." | Rows that could not be parsed, excluded from the dataset. |
| `non_numeric_values` | "12 values in column amount are not numbers and were treated as missing." | Non-numeric values inside numeric columns. |
| `non_numeric_columns` | "2 columns (region, notes) are not numeric and cannot be analysed. Numeric columns: amount, quantity." | Columns that cannot be analysed. |
| `renamed_columns` | "3 column names were empty or duplicated and were renamed: column_4, amount_2, amount_3." | Empty or duplicate column names renamed. |
| `no_numeric_columns` | "No column in this file is numeric, so detection cannot run." | No numeric column exists. |
| `single_column` | "This file has one column (amount); detection can run on it." | The file has only one column. |

Warnings never fail an upload.

---

## Anomaly detection pipeline

Implemented in `backend/app/detector.py`. Deterministic: the same dataset, columns and
contamination always produce byte-identical results.

1. **Validate** — `columns` must be non-empty, unique, present in the dataset and of type
   `numeric`; `contamination` must be a number in `[0.001, 0.5]`; the dataset must have at least
   **10** data rows; the response must fit the cell budget (see *Limits*). Violations return
   `422` (see *Errors*).
2. **Build the matrix** — `X` is `rows × len(columns)` in the order the columns were requested.
   Each cell is coerced to `float`; anything that does not parse becomes `NaN`.
3. **Impute** — every `NaN` is replaced by the **median of its column** over the analysed rows.
   Rows are never dropped. A column that is entirely `NaN` is rejected with
   `column_not_numeric`.
4. **Scale** — `StandardScaler` fitted on `X` (zero mean, unit variance). A constant column gets
   scale `1.0` and therefore contributes nothing.
5. **Model** — `IsolationForest(n_estimators=200, max_samples="auto", contamination=contamination,
   random_state=42, n_jobs=1)`, fitted on the scaled matrix. `random_state=42` and `n_jobs=1` are
   fixed constants in `config.py` and are echoed in the response.
6. **Raw score** — `raw = -model.score_samples(X_scaled)`; higher means more anomalous.
7. **Normalise** — `score = (raw - raw.min()) / (raw.max() - raw.min())`, rounded to **4**
   decimals. If `raw.max() == raw.min()` (every row identical) every score is `0.0`. Scores are
   comparable only within one run: `1.0` is the most anomalous row of the run, `0.0` the least.
8. **Status** — `model.predict(X_scaled)`: `-1` → `"Anomaly"`, `1` → `"Normal"`. The model's own
   contamination-derived offset is the threshold, so the anomaly count tracks `contamination`.
9. **Summary** — `rows_analysed = len(X)`, `anomaly_count`, `anomaly_percentage` (2 decimals),
   `threshold_score` = the lowest `score` among the rows marked `Anomaly`, or `null` when there
   are none.

**Edge cases**

- Fewer than 10 rows → `422 insufficient_rows`.
- One selected column → valid; the model runs on that single feature.
- No anomalies at the chosen contamination → valid; every row is `Normal`, `threshold_score` is
  `null`, and the UI says so.
- Every row flagged → valid; the UI says so.
- 10 000 rows × 10 columns × 200 trees runs in a few seconds (well inside the 60 s budget) and the
  JSON response is about 1.5 MB (about 0.3 MB gzipped).

---

## API contract

Base path `/api`. All request and response bodies are JSON (`application/json`) except the upload,
which is `multipart/form-data`. All timestamps are ISO 8601 UTC with a `Z` suffix. JSON responses
over 1 KiB are gzipped when the client sends `Accept-Encoding: gzip`.

### Error envelope

Every non-2xx response has exactly this shape:

```json
{
  "error": {
    "code": "file_too_large",
    "message": "The file is 13,000,000 bytes (12.4 MiB); the largest accepted file is 10 MiB (10,485,760 bytes).",
    "details": { "size_bytes": 13000000, "max_file_size_bytes": 10485760 }
  }
}
```

`message` is a complete sentence that can be shown to the user as-is. Every message states the
accepted format or range, so the user knows what to correct without opening this document.
`details` is an object and may be empty.

| Status | `code` | `message` | When (and `details`) |
| --- | --- | --- | --- |
| 400 | `missing_file` | "No file was received. Send the CSV as a multipart/form-data part named `file`." | The multipart body has no `file` part. |
| 404 | `dataset_not_found` | "This dataset is no longer available. Datasets expire 60 minutes after upload and are lost when the server restarts; upload the file again." | Unknown or expired `dataset_id`, including "no file uploaded yet". |
| 404 | `not_found` | "There is no API endpoint at this path. The available endpoints are GET /api/health, GET /api/config, POST /api/datasets, DELETE /api/datasets/{id} and POST /api/detect." | Unknown `/api` path. |
| 413 | `file_too_large` | "The file is 13,000,000 bytes (12.4 MiB); the largest accepted file is 10 MiB (10,485,760 bytes)." | File exceeds 10 MiB. `details`: `size_bytes`, `max_file_size_bytes`. |
| 415 | `unsupported_file_type` | "book.xlsx is not accepted. Upload a file with the .csv extension (for example sales.csv)." | Extension is not `.csv`. `details`: `file_name`, `accepted_extensions`. |
| 422 | `empty_file` | "The file is empty. Upload a .csv file with a header row and at least one data row." / "The file has a header row but no data rows. Upload a .csv file with at least one data row." | File is 0 bytes, or no data row survives parsing. |
| 422 | `csv_parse_error` | One message per `reason`, see the table below. | The file has no usable CSV structure. `details`: `reason`. |
| 422 | `too_many_rows` | "The file has 60,000 data rows; the maximum is 50,000." | More than 50 000 data rows. `details`: `row_count`, `max_rows`. |
| 422 | `too_many_columns` | "The file has 240 columns; the maximum is 200." | More than 200 columns. `details`: `column_count`, `max_columns`. |
| 422 | `no_columns_selected` | "Select at least one numeric column to analyse." | `columns` is empty. |
| 422 | `unknown_column` | "Column revenue does not exist in this dataset. Available columns: date, amount, quantity, region, notes." | A requested column is not in the dataset. `details`: `column`, `available_columns`. |
| 422 | `duplicate_column` | "Column amount was selected more than once. List each column once." | A column is requested twice. `details`: `column`. |
| 422 | `column_not_numeric` | "Column region is not numeric and cannot be analysed. Numeric columns you can select: amount, quantity." | A requested column is not of type `numeric`. `details`: `column`, `type`, `numeric_columns`. |
| 422 | `invalid_contamination` | "Sensitivity must be a number between 0.001 and 0.5, for example 0.05." | Not a number, or outside `[0.001, 0.5]`. `details`: `contamination`, `min`, `max`. |
| 422 | `insufficient_rows` | "Detection needs at least 10 data rows; this dataset has 4." | Fewer than 10 data rows. `details`: `row_count`, `min_rows_for_detection`. |
| 422 | `dataset_too_large_for_detection` | "This dataset has 10,000,000 cells (50,000 rows × 200 columns); detection accepts at most 1,000,000 cells (rows × columns). Upload a smaller file, with fewer rows or fewer columns." | The detection response would exceed the cell budget. `details`: `cells`, `max_detect_cells`, `row_count`, `column_count`. |
| 500 | `internal_error` | "The request failed unexpectedly. Try again." | Unexpected failure; details are logged, not returned. |

`csv_parse_error` messages by `details.reason`:

| `reason` | `message` |
| --- | --- |
| `undecodable` | "The file is not valid UTF-8 or Windows-1252 text, so it cannot be read as CSV. Save the file as UTF-8 and upload it again." |
| `no_delimiter` | "No delimiter was found. The file must be a table separated by commas, semicolons, tabs or pipes, with a header row." |
| `broken_header` | "The header row is not valid CSV, for example an unterminated double quote. Fix the quoting in the first row and upload it again." |
| `broken_quoting` | "More than 10 % of the lines are not valid CSV (broken quoting). Fix the double quotes in the file and upload it again." |

### `GET /api/health`

`200 OK`

```json
{ "status": "ok", "version": "0.1.0" }
```

Used by the container `HEALTHCHECK`. It never touches the dataset store.

### `GET /api/config`

`200 OK` — the frontend reads this once on mount so limits are never duplicated in the UI.

```json
{
  "max_file_size_bytes": 10485760,
  "max_rows": 50000,
  "max_columns": 200,
  "max_detect_cells": 1000000,
  "max_default_selected_columns": 10,
  "accepted_extensions": [".csv"],
  "sample_rows": 5,
  "score_decimals": 4,
  "contamination": { "default": 0.05, "min": 0.001, "max": 0.5, "step": 0.001 },
  "min_rows_for_detection": 10
}
```

### `POST /api/datasets`

Upload and parse a CSV. `multipart/form-data` with one part named `file`.

**`201 Created`**

```json
{
  "dataset_id": "9f1c2b7e4a5d4c8e9b0a1f2d3c4b5a69",
  "file_name": "sales.csv",
  "size_bytes": 48213,
  "encoding": "utf-8-sig",
  "delimiter": ",",
  "row_count": 1200,
  "column_count": 5,
  "columns": [
    { "index": 0, "name": "date",     "type": "datetime", "missing_count": 0, "sample_values": ["2024-01-01", "2024-01-02"] },
    { "index": 1, "name": "amount",   "type": "numeric",  "missing_count": 3, "sample_values": ["12.5", "8.0"] },
    { "index": 2, "name": "quantity", "type": "numeric",  "missing_count": 0, "sample_values": ["3", "7"] },
    { "index": 3, "name": "region",   "type": "text",     "missing_count": 0, "sample_values": ["north", "south"] },
    { "index": 4, "name": "notes",    "type": "text",     "missing_count": 0, "sample_values": ["gift wrap", "pallet"] }
  ],
  "numeric_columns": ["amount", "quantity"],
  "datetime_columns": ["date"],
  "sample_rows": [
    { "row_index": 0, "values": ["2024-01-01", "12.5", "3", "north", "gift wrap"] },
    { "row_index": 1, "values": ["2024-01-02", null,   "7", "south", "pallet"] }
  ],
  "warnings": [
    { "code": "missing_values", "message": "3 values are missing in 1 column (amount); they are imputed with the column median when detection runs.", "count": 3, "columns": ["amount"] },
    { "code": "repaired_rows", "message": "2 rows had a different number of fields than the header and were repaired (row 17: 1 field added, row 42: 1 field dropped).", "count": 2, "row_indexes": [17, 42] }
  ],
  "limits": { "max_file_size_bytes": 10485760, "max_rows": 50000, "max_columns": 200 }
}
```

- `column_count` is always `columns.length`, and `columns` is in file order with `index` running
  `0 … column_count-1`. `missing_count` is the count of missing values in that column.
- `sample_values` holds up to 3 non-missing raw values as strings.
- `numeric_columns` and `datetime_columns` are **subsets of `columns`**: they list the names of the
  entries whose `type` is `numeric` or `datetime`, in file order, and may be empty. The example
  above has 5 columns, 2 of which are numeric and 1 datetime.
- `sample_rows` holds the first `sample_rows` (5) data rows; the example shows 2 of them, and
  `row_count` is 1200, for brevity. In every row object, **`values` is always exactly
  `column_count` entries long and aligned 1:1 with `columns`**: `values[j]` is the raw string of
  `columns[j]`, or `null` when the field is missing. Never a partial array.
- `warnings` may be empty. `row_indexes` is capped at the first 50 entries; `count` is the total.
- `delimiter` is one of `,` `;` `\t` `|`, or `""` for a consistent single-column file.

**Errors** — `400 missing_file`, `413 file_too_large`, `415 unsupported_file_type`,
`422 empty_file`, `422 csv_parse_error`, `422 too_many_rows`, `422 too_many_columns`.

### `DELETE /api/datasets/{dataset_id}`

Discards a dataset. `204 No Content` with an empty body. `404 dataset_not_found` if unknown.
The frontend calls this when the user replaces the file; it is best-effort.

### `POST /api/detect`

Runs detection on a stored dataset.

**Request**

```json
{
  "dataset_id": "9f1c2b7e4a5d4c8e9b0a1f2d3c4b5a69",
  "columns": ["amount", "quantity"],
  "contamination": 0.05
}
```

`contamination` is optional and defaults to `0.05`.

**`200 OK`**

```json
{
  "run_id": "c1a2b3d4e5f60718293a4b5c6d7e8f90",
  "dataset_id": "9f1c2b7e4a5d4c8e9b0a1f2d3c4b5a69",
  "created_at": "2024-05-01T10:22:31Z",
  "params": { "columns": ["amount", "quantity"], "contamination": 0.05 },
  "model": {
    "name": "IsolationForest",
    "n_estimators": 200,
    "random_state": 42,
    "contamination": 0.05,
    "scaler": "StandardScaler",
    "imputation": "median"
  },
  "summary": {
    "rows_analysed": 1200,
    "anomaly_count": 60,
    "anomaly_percentage": 5.0,
    "threshold_score": 0.7412,
    "score_decimals": 4
  },
  "columns": [
    { "index": 0, "name": "date",     "type": "datetime" },
    { "index": 1, "name": "amount",   "type": "numeric" },
    { "index": 2, "name": "quantity", "type": "numeric" },
    { "index": 3, "name": "region",   "type": "text" },
    { "index": 4, "name": "notes",    "type": "text" }
  ],
  "rows": [
    { "row_index": 0, "values": ["2024-01-01", "12.5", "3", "north", "gift wrap"], "score": 0.1023, "status": "Normal" },
    { "row_index": 1, "values": ["2024-01-02", null,   "7", "south", "pallet"],    "score": 0.9123, "status": "Anomaly" }
  ]
}
```

- `columns` lists **all** original columns of the dataset in file order — the same list as
  `POST /api/datasets` returned, so `columns.length === column_count` (5 above).
- `rows` contains **every** row of the dataset, in `row_index` order, with all original columns; the
  example shows 2 of the 1200 rows for brevity.
- **`values` is always aligned 1:1 with `columns`**: every `rows[i].values` has exactly
  `results.columns.length` entries, in `results.columns` order, using the same raw-string-or-`null`
  convention as `sample_rows`. It is never a partial array and never a per-selected-column array,
  even though only the selected columns were modelled. The CSV export builds its header from
  `results.columns`, so this alignment is what guarantees one exported field per column on every
  row.
- `score` is a number rounded to `score_decimals` (4) places; `status` is exactly `"Normal"` or
  `"Anomaly"`.
- The response is self-contained: the chart, the table and the export all read from it, so a run
  never has to be repeated. Its size is bounded by the cell budget described in *Limits*.

**Errors** — `404 dataset_not_found`, `422 no_columns_selected`, `422 unknown_column`,
`422 duplicate_column`, `422 column_not_numeric`, `422 invalid_contamination`,
`422 insufficient_rows`, `422 dataset_too_large_for_detection`.

### Export

Export is **client-side**. The detection response already holds every original value, the score
and the status, so the browser serialises the CSV from the same array the table renders. This
guarantees the file matches the table exactly, needs no extra round trip, and keeps the server
stateless. See *Export* in the frontend section.

---

## Frontend

### State

One `useReducer` store in `App.tsx` (`frontend/src/state/reducer.ts`). No state library.

```ts
type Phase = 'empty' | 'uploading' | 'ready' | 'detecting';

interface AppState {
  phase: Phase;
  config: AppConfig | null;          // from GET /api/config
  dataset: DatasetPreview | null;    // from POST /api/datasets
  selectedColumns: string[];         // numeric columns chosen for detection
  contamination: number;             // default from config
  results: DetectionResult | null;   // from POST /api/detect
  statusFilter: 'all' | 'normal' | 'anomaly';
  sort: { key: string; direction: 'asc' | 'desc' } | null; // key: column name | 'score'
  page: number;                      // 0-based
  pageSize: number;                  // 25 | 50 | 100 | 250, default 50
  selectedRowIndex: number | null;
  chart: {
    xColumn: string | null;          // numeric column, default first analysed
    yColumn: string | null;          // numeric column, default second analysed
    mode: 'scatter' | 'timeseries';
    showAnomalies: boolean;          // default true
  };
  uploadProgress: number | null;     // 0..100 while uploading
  error: { scope: 'upload' | 'detect' | 'global'; code: string; message: string } | null;
  announcement: string;              // text pushed to the live region
}
```

**State flow**

- `empty` → user picks or drops a file → `uploading` → `POST /api/datasets` → `ready`.
- `ready` → user selects columns and sensitivity → `POST /api/detect` → `detecting` → `ready`
  with `results` set.
- A failed upload (including `csv_parse_error`) returns to `empty`: the error is shown next to the
  upload control and the page stays usable for another file.
- Uploading a new file **clears** `results`, `selectedColumns`, `sort`, `page`,
  `selectedRowIndex` and `error`, and calls `DELETE /api/datasets/{previous id}`.
- Running detection again **replaces** `results` and resets `page` to 0 and `selectedRowIndex` to
  `null`; `statusFilter` and `sort` are kept.
- Defaults after a successful upload: `selectedColumns` = the first **10** numeric columns in file
  order (fewer when the dataset has fewer) — `config.max_default_selected_columns`. The cap of 10
  applies **only to the default**: when a dataset has more than 10 numeric columns the selector
  shows the note "The first 10 numeric columns are selected by default; you can select more." and
  the user may tick any number of columns. `chart.xColumn` / `chart.yColumn` = the first two
  analysed columns, or the first column twice when only one is analysed; `chart.mode = 'scatter'`.

### Components

| Component | Responsibility |
| --- | --- |
| `App.tsx` | Layout, reducer, API calls, live-region announcements, section order: upload → preview → detection controls → summary → chart → table → export. |
| `UploadPanel.tsx` | Drop zone (drag over the whole panel, visible `is-dragging` state) plus a `<input type="file" accept=".csv">` labelled "Choose file". Client-side pre-checks (extension, 0 bytes, size limit from `config`) before uploading. Progress bar while uploading; all controls disabled during upload. |
| `PreviewPanel.tsx` | Row count, column list in file order with a `numeric` / `datetime` / `text` badge and a missing-value count, the sample-rows table, and the warning list. Explains when no numeric column exists. |
| `ColumnSelector.tsx` | Checkbox per column. Non-numeric columns are rendered disabled with the text "not numeric — cannot be analysed". Shows the default-selection note when more than 10 numeric columns exist. |
| `SensitivityControl.tsx` | Number input plus range slider, `min`/`max`/`step` from `config`, default `0.05`, with the help text "Expected proportion of anomalies. Raising it flags more rows; lowering it flags fewer." |
| `SummaryMetrics.tsx` | Rows analysed, anomalies found, percentage of anomalies, threshold score. |
| `AnomalyChart.tsx` | Plotly chart plus its own controls: x/y column selects, scatter/time-series toggle, "Show anomalies" checkbox, "Reset view" button. |
| `ResultsTable.tsx` | Status filter, sortable headers, pagination, row selection. |
| `ExportButton.tsx` | Disabled until `results` exists; builds and downloads the CSV. |
| `ErrorMessage.tsx` | Renders an error next to the control that caused it, with an icon and the word "Error" so it is not colour-only. |
| `LiveRegion.tsx` | Two `aria-live` regions: `polite` for status, `assertive` for errors. |

### Chart

`lib/chart.ts` builds Plotly `data` and `layout`; `AnomalyChart.tsx` renders
`<Plot data={...} layout={...} config={{ displaylogo: false, responsive: true }} />`.

**Scatter mode** (default) — `scattergl` traces:

| Trace | Points | Marker |
| --- | --- | --- |
| `Normal` | rows with `status === 'Normal'` | circle, `#1d4ed8`, size 6, opacity 0.75 |
| `Anomaly` | rows with `status === 'Anomaly'` | diamond, `#b91c1c`, size 10, opacity 0.95 |
| `Selected row` | the row matching `selectedRowIndex` | open circle, `#111827`, size 16, line width 2 |

x = `chart.xColumn`, y = `chart.yColumn`. Normal and anomaly points differ by **shape and
colour**, and the legend names both series.

**Time-series mode** — x = the first `datetime` column's raw values when the dataset has one,
otherwise the row index; y = `chart.yColumn`. Normal rows are a `scattergl` line with circle
markers, anomalies a separate diamond-marker trace so they stay visible on top.

**Hover tooltip** — Plotly's default tooltip is never used. Every trace carries its own
`customdata` and an explicit `hovertemplate`, built once per run in `lib/chart.ts`.

- `customdata[i]` for a plotted point is one flat array:
  `[row_index, value_1 … value_N, score, status]` — the `row_index` from `results.rows[i]`, the
  row's `values` in `results.columns` order (`null` displayed as `—`), the anomaly `score` and the
  `status` string. Indices are fixed at build time, so `hovertemplate` is a single string per
  trace:

  ```
  <b>Row %{customdata[0]}</b><br>date: %{customdata[1]}<br>amount: %{customdata[2]}<br>
  quantity: %{customdata[3]}<br>region: %{customdata[4]}<br>notes: %{customdata[5]}<br>
  Anomaly score: %{customdata[6]:.4f}<br>Status: %{customdata[7]}<extra></extra>
  ```

  i.e. one `<column name>: %{customdata[j]}` line per original column in `results.columns`
  order, then `Anomaly score:` with the same 4 decimals as the table and the export, then
  `Status:`. `<extra></extra>` removes the secondary trace-name box, so the tooltip contains
  exactly the row's values, its anomaly score and its status. Example output for row 1 of the
  dataset above:

  ```
  Row 1
  date: 2024-01-02
  amount: —
  quantity: 7
  region: south
  notes: pallet
  Anomaly score: 0.9123
  Status: Anomaly
  ```

- The identical `customdata`/`hovertemplate` pair is used by all three traces and in **both**
  views: in scatter mode `x`/`y` are the two chosen columns, in time-series mode `x` is the
  datetime column (or the row index) and `y` the chosen column. Hovering a point therefore shows
  the same fields in either mode, and the tooltip also works for the selected-row marker.
- With more than **20** original columns the tooltip is truncated deterministically: the template
  lists the two plotted columns and the analysed columns, then `… N more columns in the results
  table` instead of the remaining values. The score and status lines are always present.

**Controls** — all native HTML elements, keyboard operable, in DOM order: x column select, y
column select, view toggle (two radio buttons), "Show anomalies" checkbox, "Reset view" button
(calls `Plotly.relayout` to restore the full axis ranges). Plotly's own modebar is kept for
zoom/pan but is not the only way to reach any function.

**Empty and edge states** — no anomalies: the data still renders and a note says "No anomalies
were detected at this sensitivity."; all rows anomalous: the data still renders and a note says
"Every row was flagged as an anomaly at this sensitivity."

**Performance** — `scattergl` (WebGL) keeps 10 000 points interactive; the chart is memoised on
`results`, `chart` and `selectedRowIndex` so table interaction does not re-render it. The
`customdata` arrays are built once per run, not on every hover.

**Accessibility** — the chart container has `role="img"` and an `aria-label` describing the plot
("Scatter plot of amount against quantity for 1200 rows; 60 anomalies are marked with diamonds"),
plus a visually hidden paragraph with the same summary and a pointer to the results table, which
holds the same data.

### Results table

- Columns: every original column in file order, then `Anomaly Score`, then `Status`.
- `Status` renders the text `Normal` or `Anomaly` **plus** a shape glyph (● / ◆) so it is never
  colour-only.
- Scores render with `score.toFixed(4)` — the same 4 decimals as the API and the export.
- Filter: three radio buttons — All / Normal only / Anomaly only.
- Sort: clicking a header toggles asc/desc; `aria-sort` is set on the active header. Numeric
  columns and `Anomaly Score` sort numerically, `datetime` columns by parsed date, `text` columns
  with `localeCompare`. Missing values sort last in both directions.
- Pagination: `pageSize` 25/50/100/250 (default 50) with Previous/Next and a caption reading
  "Showing 1–50 of 60 matching rows (1200 total)".
- Clicking a row (or pressing Enter on it) sets `selectedRowIndex`, which highlights the point in
  the chart. Rows are focusable (`tabIndex={0}`) and the selected row is marked `aria-selected`.
- Before any detection run the table area shows the empty state "Run detection to see results."
- The table sits in a `overflow-x: auto` container so it scrolls inside itself on narrow screens.

### Export

`lib/csv.ts` serialises `results.columns` + `results.rows` with an RFC 4180 writer:

- Header: the names from `results.columns`, then `Anomaly Score`, then `Status`. Each row has one
  field per entry of `results.columns` (plus the two added columns), because `values` is aligned
  1:1 with `columns`.
- One line per row, in `row_index` order — the same order as the table.
- A field is quoted when it contains `,`, `"`, `\r` or `\n`; `"` is doubled. Non-ASCII characters
  are written as-is (UTF-8 with a BOM so spreadsheet applications detect the encoding).
- `Anomaly Score` is written with 4 decimals; `Status` is `Normal` or `Anomaly`.
- Missing values are written as an empty field.
- File name: `<original name without .csv>_anomalies_<YYYYMMDD-HHmmss>.csv`.
- The download is triggered with a `Blob` + `URL.createObjectURL` and an `<a download>` click, then
  the object URL is revoked. 10 000 rows serialise in well under a second.
- Skipped rows are absent from the export exactly as they are absent from the table; the text next
  to the download control states this.

### Responsiveness and accessibility

- Layout is a single column below `768px` and two columns above; nothing exceeds the viewport at
  `360px` (no page-level horizontal scrolling).
- Every control is a native element with a programmatically associated `<label>`; the file input
  carries `accept=".csv"` and an `aria-describedby` naming the accepted format and size limit.
- Visible focus ring on every focusable element (`:focus-visible` outline, 2px, `#1d4ed8`).
- Logical DOM order matches the visual order; no positive `tabindex`.
- Text and UI colours meet WCAG 2.1 AA contrast on the light background.
- Status is conveyed by text and shape, never colour alone.
- Upload results, detection completion, errors and summary metrics are announced through the live
  regions.
- `@media (prefers-reduced-motion: reduce)` disables transitions and animations, and Plotly
  transitions are turned off.
- Targets current Chrome, Firefox and Safari.

---

## Deployment

### Container

A single multi-stage `Dockerfile` at the repository root:

1. **`node:20-alpine`** — `npm ci` in `frontend/`, then `npm run build` → `frontend/dist`.
2. **`python:3.11-slim`** — `pip install --no-cache-dir -r backend/requirements.txt`, copy
   `backend/app` to `/app/app`, copy `frontend/dist` to `/app/static`.

Runtime configuration:

- `WORKDIR /app`, `ENV PYTHONUNBUFFERED=1`
- `EXPOSE 8000`
- `CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]`
- `HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health').status==200 else 1)"`

`--workers 1` is required: the dataset store lives in process memory.

`.dockerignore` excludes `.git`, `node_modules`, `frontend/dist`, `backend/.venv`, `tests`,
`__pycache__`, `.pytest_cache`.

### Run locally

```bash
# Backend (API on http://localhost:8000)
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt -r backend/requirements-dev.txt
backend/.venv/bin/uvicorn app.main:app --reload --port 8000 --app-dir backend

# Frontend (dev server on http://localhost:5173, proxies /api to :8000)
cd frontend && npm ci && npm run dev
```

```bash
# Whole product as it ships (http://localhost:8000)
docker build -t anomaly-app .
docker run --rm -p 8000:8000 anomaly-app
```

### Release

`.github/workflows/cd.yml` builds the image and pushes
`ghcr.io/futurxcompany/anomaly-app:<tag>` and `:latest`, then starts the published image and waits
for its `HEALTHCHECK` to report healthy.

---

## Testing

Every test lives under `tests/`. Tests make no network calls and need no external services; the
app is exercised in-process.

| Layer | Tool | What it covers |
| --- | --- | --- |
| CSV parsing | pytest (`tests/backend/test_csv_parser.py`) | BOM, CRLF, `;` and tab delimiters, quoted fields with commas and newlines, missing-value tokens, numeric/datetime/text typing, repaired and skipped rows, renamed columns, non-ASCII column names, size/row/column limits, each of the four `csv_parse_error` reasons (`undecodable`, `no_delimiter`, `broken_header`, `broken_quoting` at the 10 % boundary), and the consistent single-column file that must still parse. |
| Detector | pytest (`tests/backend/test_detector.py`) | Median imputation, scaling, score range `[0,1]`, 4-decimal rounding, threshold from contamination, determinism (two runs identical), single column, constant column, all-identical rows, too few rows. |
| API | pytest + `TestClient` (`tests/backend/test_datasets_api.py`, `test_detect_api.py`, `test_health.py`) | Every endpoint's success shape and every error code in the table above with its message, `values.length === column_count` in both responses, the error envelope for FastAPI's own validation failures, and `dataset_too_large_for_detection` at the cell budget. |
| Frontend units | Vitest (`tests/frontend/*.test.ts`) | Reducer transitions (including the 10-column default and the return to `empty` after a failed upload), CSV serialiser quoting/escaping and file naming, score and percentage formatting, `customdata`/`hovertemplate` construction in `chart.test.ts`. |
| Frontend components | Vitest + Testing Library (`tests/frontend/*.test.tsx`) | Upload validation messages, preview rendering, column selector disabling non-numeric columns, table filtering/sorting/pagination, chart trace construction, tooltip template and empty states, export button enablement. `fetch` and Plotly are mocked. |
| End to end | pytest (`tests/e2e/test_served_app.py`) | With `frontend/dist` built, `GET /` returns the SPA, `GET /assets/*` returns a hashed asset, an unknown `/api` path returns the error envelope, and upload → detect → export-shape works against the served app. Skipped when `frontend/dist/index.html` is absent. |

### `scripts/test`

A bash script at `scripts/test`, run from the repository root, that runs **every** test of the
project and exits non-zero when any of them fails:

1. **Backend** — create `backend/.venv` and install `requirements.txt` + `requirements-dev.txt`
   only if the venv is missing; then `backend/.venv/bin/python -m pytest` from the repository
   root (config in `pytest.ini`: `testpaths = tests/backend`, `pythonpath = backend`).
2. **Frontend** — every step runs **inside `frontend/`**, where `tsconfig.json`, `vitest.config.ts`
   and `node_modules/.bin` live: `(cd frontend && npm ci …)` only when `node_modules` is missing,
   then `(cd frontend && npx tsc --noEmit)`, `(cd frontend && npx vitest run --config
   vitest.config.ts)` and `(cd frontend && npm run build)`. `npx tsc --noEmit` must not be run from
   the repository root: there is no root `tsconfig.json`, so it would silently type-check nothing.
3. **End to end** — from the repository root, `backend/.venv/bin/python -m pytest tests/e2e` after
   the frontend build.

Each stage runs even if an earlier one failed; the script records failures and exits `1` if any
stage failed, `0` otherwise. Dependency installation is the only step that may use the network —
the tests themselves never do. The script relies only on the `python3` and `node`/`npm` already
present on the CI runner, so no extra workflow setup step is needed.

CI (`.github/workflows/ci.yml`) runs `bash scripts/test`, then builds the image and waits for the
container to become healthy.

---

## Limits and known limitations

| Limit | Value | Enforced by |
| --- | --- | --- |
| Upload size | 10 MiB (`10 485 760` bytes) | `POST /api/datasets` (`file_too_large`), client pre-check |
| Data rows in a file | 50 000 | `POST /api/datasets` (`too_many_rows`) |
| Columns in a file | 200 | `POST /api/datasets` (`too_many_columns`) |
| Minimum rows for detection | 10 | `POST /api/detect` (`insufficient_rows`) |
| Sensitivity (contamination) | `0.001` – `0.5`, default `0.05` | `POST /api/detect` (`invalid_contamination`) |
| Numeric columns pre-selected | up to 10 (`max_default_selected_columns`) | frontend default only, not a limit |
| Detection response cells | 1 000 000 (`row_count × column_count`) | `POST /api/detect` (`dataset_too_large_for_detection`) |

**Worst case of the self-contained detect response.** `POST /api/detect` returns every row with
all original columns, so a 50 000-row, 200-column dataset would be 10 000 000 values. Two measures
bound it:

1. **The 10 MiB upload limit** already caps the raw text in `rows` at about 10 MiB (10 485 760
   bytes of source text), because the values returned are the values that were uploaded.
2. **The cell budget** caps `row_count × column_count` at **1 000 000**; a larger dataset is
   refused with `422 dataset_too_large_for_detection` before the model runs. So 50 000 rows is
   detectable only up to 20 columns, and 200 columns only up to 5 000 rows.

At the budget the JSON body is roughly 10–12 MB (200 bytes per cell at most, typically much
less), and `GZipMiddleware` reduces it to roughly 2–3 MB on the wire. The documented 10 000 rows
× 10 columns case is 100 000 cells and about 1.5 MB. Upload and preview are not affected by the
cell budget — a large file still previews with 5 sample rows.

Other known limitations:

- Only numeric columns are analysed; `text` and `datetime` columns are shown but never modelled.
- No labelled evaluation: there is no ground truth, so no precision/recall is reported.
- One file at a time; datasets live in process memory for 60 minutes and are lost on restart.
- The server runs as a single process, so the store is not shared across replicas.
- Scores are comparable only within one run, never across runs or datasets.
