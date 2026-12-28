// Prints the Vite plugins the test configuration resolves and reports whether
// the shared test setup file can be loaded by that configuration.
//
// Run it from the repository root with:
//   node frontend/tools/diag.mjs
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(frontendDir, '..');
const setup = path.join(repoRoot, 'tests/frontend/setup.ts');

const server = await createServer({
  configFile: path.join(frontendDir, 'vitest.config.ts'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});

console.log('plugins:', server.config.plugins.map((plugin) => plugin.name).join(', '));
console.log('setup file present:', existsSync(setup));

const resolved = await server.pluginContainer.resolveId(setup);
const loaded = resolved ? await server.pluginContainer.load(resolved.id) : null;
console.log('setup file loads:', loaded !== null);

await server.close();
