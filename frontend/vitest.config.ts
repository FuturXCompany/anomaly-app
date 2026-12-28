import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const frontendDir = __dirname;
const repoRoot = path.resolve(frontendDir, '..');
const modules = path.resolve(frontendDir, 'node_modules');

// The tests live in tests/frontend at the repository root, so the project root is
// the repository root and every package the tests import lives in
// frontend/node_modules, outside that root. Each one is aliased to its directory
// there; a subpath import such as `react-plotly.js/factory` or
// `@testing-library/jest-dom/vitest` then resolves inside the aliased directory.
const packages = [
  'react',
  'react-dom',
  'react-plotly.js',
  'plotly.js-dist-min',
  '@testing-library/react',
  '@testing-library/jest-dom',
];

export default defineConfig({
  root: repoRoot,
  cacheDir: path.join(modules, '.vite'),
  plugins: [react()],
  resolve: {
    alias: Object.fromEntries(packages.map((name) => [name, path.join(modules, name)])),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    css: false,
    restoreMocks: true,
    setupFiles: [path.join(repoRoot, 'tests/frontend/setup.ts')],
    include: ['tests/frontend/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        // The packages the tests import are resolved from frontend/node_modules.
        moduleDirectories: [modules, 'node_modules'],
      },
    },
  },
});
