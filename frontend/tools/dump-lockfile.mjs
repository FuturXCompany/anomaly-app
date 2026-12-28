// Regenerates frontend/package-lock.json from frontend/package.json.
//
// Run it from anywhere with a network connection to the npm registry:
//
//   node frontend/tools/dump-lockfile.mjs
//
// The existing lockfile is removed first so npm resolves the whole tree from
// the registry instead of keeping the entries that are already recorded.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

rmSync(path.join(frontendDir, 'package-lock.json'), { force: true });

execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {
  cwd: frontendDir,
  stdio: 'inherit',
});

const lockfile = JSON.parse(readFileSync(path.join(frontendDir, 'package-lock.json'), 'utf8'));
const entries = Object.keys(lockfile.packages ?? {}).filter(Boolean);
console.log(`package-lock.json now records ${entries.length} packages.`);
