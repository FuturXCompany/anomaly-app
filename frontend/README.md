# Web interface

The single-page interface for the anomaly detection app: upload a CSV dataset, preview what was
read, choose the numeric columns and the sensitivity, inspect the flagged rows in a chart and a
table, and download the results as a CSV file.

React 18 + TypeScript 5 + Vite 5, plain CSS, and Plotly.js (`plotly.js-dist-min`) through
`react-plotly.js`. The production build is served by the API from the same origin on port 8000.

## Commands

Run them inside `frontend/`:

| Command | What it does |
| --- | --- |
| `npm ci` | Installs the exact dependency versions recorded in `package-lock.json`. |
| `npm run dev` | Dev server on <http://localhost:5173>; proxies `/api` to <http://localhost:8000>. |
| `npm run typecheck` | `tsc --noEmit` — type-checks `src/` and the Vite and Vitest configs. |
| `npm test` | `vitest run --config vitest.config.ts` — the unit and component tests in `tests/frontend/`. |
| `npm run build` | Production build into `frontend/dist`. |
| `npm run preview` | Serves the built `dist/` locally. |

## Development

The dev server expects the API on port 8000:

```bash
# from the repository root
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt -r backend/requirements-dev.txt
backend/.venv/bin/uvicorn app.main:app --reload --port 8000 --app-dir backend

# in another terminal
cd frontend && npm ci && npm run dev
```

## Layout

- `src/App.tsx` — layout and orchestration; the whole state lives in one `useReducer` store under
  `src/state/`.
- `src/api/` — typed fetch/XHR wrappers and the API contract in `types.ts`.
- `src/components/` — upload, preview, column selector, sensitivity, summary, chart, table, export,
  error and live-region components.
- `src/lib/` — the CSV serialiser, score and percentage formatting, and the Plotly trace and
  tooltip builders.
- `src/styles.css` — the whole stylesheet, plain CSS with custom properties.
- `tests/frontend/` (at the repository root) — the Vitest + Testing Library tests. `vitest.config.ts`
  points the project root at the repository root so those tests run from here.

## Tests

`npm test` runs the tests in `tests/frontend/` with jsdom; `fetch` and Plotly are mocked, so no
network and no browser are needed. `scripts/test` at the repository root runs the typecheck, these
tests and the build, then the end-to-end suite against the built `dist/`.
