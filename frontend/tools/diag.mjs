import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(frontendDir, '..');
const setup = path.join(repoRoot, 'tests/frontend/setup.ts');

console.log('DIAG setup exists:', existsSync(setup), existsSync(setup) ? statSync(setup).size : -1);
console.log('DIAG repoRoot:', repoRoot);

try {
  execFileSync(
    'npx',
    ['vitest', 'run', '--config', 'vitest.config.ts', 'tests/frontend/format.test.ts'],
    { cwd: frontendDir, encoding: 'utf8', stdio: 'pipe' },
  );
  console.log('DIAG vitest passed');
} catch (error) {
  const output = `${error.stdout ?? ''}${error.stderr ?? ''}`;
  console.log('DIAG vitest head:');
  console.log(output.split('\n').slice(0, 45).join('\n'));
}
