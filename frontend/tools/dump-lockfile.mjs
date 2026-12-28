// Temporary helper: resolves the dependency tree with npm and prints a compact
// listing of every package it found, including the edges between them.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

rmSync(path.join(frontendDir, 'package-lock.json'), { force: true });
rmSync(path.join(frontendDir, 'node_modules'), { recursive: true, force: true });

execFileSync('npm', ['install', '--package-lock-only', '--no-audit', '--no-fund'], {
  cwd: frontendDir,
  stdio: ['ignore', 'inherit', 'inherit'],
});

const lockfile = JSON.parse(readFileSync(path.join(frontendDir, 'package-lock.json'), 'utf8'));
const compact = {};
for (const [key, entry] of Object.entries(lockfile.packages)) {
  if (!key) continue;
  const out = { v: entry.version };
  if (entry.resolved) out.r = entry.resolved;
  if (entry.dev) out.d = 1;
  if (entry.optional) out.o = 1;
  if (entry.os) out.os = entry.os;
  if (entry.cpu) out.cpu = entry.cpu;
  if (entry.bin) out.b = entry.bin;
  if (entry.dependencies) out.dp = entry.dependencies;
  if (entry.optionalDependencies) out.op = entry.optionalDependencies;
  if (entry.peerDependencies) out.pd = entry.peerDependencies;
  compact[key] = out;
}

const text = JSON.stringify(compact);
console.log(`COMPACT-BEGIN ${text.length}`);
for (let i = 0; i < text.length; i += 4000) {
  console.log(text.slice(i, i + 4000));
}
console.log('COMPACT-END');

process.exit(1);
