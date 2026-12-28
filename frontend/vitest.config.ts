import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const frontendDir = __dirname;
const repoRoot = path.resolve(frontendDir, '..');
const modules = path.resolve(frontendDir, 'node_modules');

// The tests live in tests/frontend at the repository root, so the project root is
// the repository root and the packages the tests import are resolved from
// frontend/node_modules.
export default defineConfig({
  root: repoRoot,
  cacheDir: path.join(modules, '.vite'),
  plugins: [react()],
  resolve: {
    alias: {
      react: path.join(modules, 'react'),
      'react-dom': path.join(modules, 'react-dom'),
      '@testing-library/react': path.join(modules, '@testing-library/react'),
      '@testing-library/jest-dom': path.join(modules, '@testing-library/jest-dom'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    css: false,
    restoreMocks: true,
    setupFiles: [path.join(repoRoot, 'tests/frontend/setup.ts')],
    include: ['tests/frontend/**/*.test.{ts,tsx}'],
  },
});
