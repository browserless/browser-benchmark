import { resolveGitDirty } from './git-provenance.js';

if (resolveGitDirty() !== false) {
  console.error('Benchmark source/config/input checkout must be confirmed clean before opening paid sessions.');
  process.exitCode = 1;
}
