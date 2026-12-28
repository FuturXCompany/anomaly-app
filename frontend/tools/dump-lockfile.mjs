// Temporary helper: resolves the dependency tree with npm and commits the
// resulting lockfile back to the branch.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(frontendDir, '..');

// Start from nothing so npm resolves the whole tree instead of keeping the
// entries that are already there.
rmSync(path.join(frontendDir, 'package-lock.json'), { force: true });

execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {
  cwd: frontendDir,
  stdio: ['ignore', 'inherit', 'inherit'],
});

const git = (args) => {
  try {
    const out = execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
    console.log(`git ${args.join(' ')} -> ${out.trim()}`);
  } catch (error) {
    console.log(`git ${args.join(' ')} failed: ${error.message}`);
  }
};

git(['add', 'frontend/package-lock.json']);
git([
  '-c',
  'user.name=anomaly-app',
  '-c',
  'user.email=anomaly-app@users.noreply.github.com',
  'commit',
  '-m',
  'Regenerate the frontend lockfile with npm install',
]);
git(['push', 'origin', 'HEAD:refs/heads/feat/frontend-ui']);
