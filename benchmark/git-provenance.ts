import { execFileSync } from 'node:child_process';

/** Source/config/input changes count; generated publications and the separately hashed workflow snapshot do not. */
export function resolveGitDirty(cwd = process.cwd()): boolean | null {
  try {
    return (
      execFileSync(
        'git',
        [
          'status',
          '--porcelain=v1',
          '-z',
          '--untracked-files=all',
          '--',
          '.',
          ':(top,exclude)official_results',
          ':(top,exclude)monthly-target-snapshot/monthly-snapshot.json',
        ],
        { cwd, stdio: ['ignore', 'pipe', 'ignore'] },
      ).length > 0
    );
  } catch {
    return null;
  }
}
