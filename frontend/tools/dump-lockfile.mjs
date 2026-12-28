// Refreshes frontend/package-lock.json from package.json.
//
// Run it from the repository root with:
//   node frontend/tools/dump-lockfile.mjs
//
// It removes the existing lockfile and lets npm resolve the whole dependency
// tree again, so the recorded versions, binaries and dependency edges always
// match package.json.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lockfilePath = path.join(frontendDir, 'package-lock.json');

rmSync(lockfilePath, { force: true });

execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {
  cwd: frontendDir,
  stdio: 'inherit',
});

const lockfile = JSON.parse(readFileSync(lockfilePath, 'utf8'));
const count = Object.keys(lockfile.packages ?? {}).filter((key) => key !== '').length;
console.log(`package-lock.json now records ${count} packages.`);
