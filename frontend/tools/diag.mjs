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

console.log('DIAG command:', server.config.command);
console.log('DIAG plugins:', server.config.plugins.map((plugin) => plugin.name).join(','));
console.log('DIAG exists:', existsSync(setup));

const resolved = await server.pluginContainer.resolveId(setup);
console.log('DIAG resolveId:', JSON.stringify(resolved));

const id = resolved?.id ?? setup;
const loaded = await server.pluginContainer.load(id);
console.log('DIAG load:', loaded === null ? 'null' : `len=${loaded.code.length}`);

await server.close();
