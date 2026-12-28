// Temporary diagnostic: report the outcome of `npm ci`.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modules = path.join(frontendDir, 'node_modules');

console.log('DIAG node_modules present:', existsSync(modules), existsSync(modules) ? readdirSync(modules).length : 0);
console.log('DIAG .bin/vite present:', existsSync(path.join(modules, '.bin', 'vite')));

let output = '';
let failed = false;
try {
  output = execFileSync('npm', ['ci', '--no-audit', '--no-fund'], {
    cwd: frontendDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
} catch (err) {
  failed = true;
  output = `${err.stdout ?? ''}\n${err.stderr ?? ''}`;
}

console.log('DIAG npm ci failed:', failed);
for (const line of output.trim().split('\n').slice(0, 22)) {
  console.log(`DIAG| ${line}`);
}
