// Temporary helper: resolves the dependency tree with npm and prints the
// resulting lockfile so it can be committed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {
  cwd: frontendDir,
  stdio: ['ignore', 'ignore', 'inherit'],
});

const lock = readFileSync(path.join(frontendDir, 'package-lock.json'), 'utf8');
const compact = JSON.stringify(JSON.parse(lock));
const size = 1500;
console.log(`LOCKFILE-BEGIN length=${compact.length}`);
for (let i = 0; i < compact.length; i += size) {
  console.log(`LOCK ${compact.slice(i, i + size)}`);
}
console.log('LOCKFILE-END');
