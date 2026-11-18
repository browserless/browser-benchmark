// Applies run-agentic.ts's --task-shard <k>/<n> filter (index % n === k), so a CI matrix can split a task
// set across parallel jobs without a hardcoded task-id list that would go stale. Returns the parsed identity
// with the slice so run metadata can preserve which shard produced it.
export function applyTaskShard<T>(
  candidates: T[],
  shardArg: string | undefined,
): { tasks: T[]; shard: { index: number; count: number } | undefined } {
  if (!shardArg) return { tasks: candidates, shard: undefined };
  const match = /^(\d+)\/(\d+)$/.exec(shardArg);
  if (!match) throw new Error(`--task-shard must look like "<k>/<n>" (e.g. "0/5"), got "${shardArg}"`);
  const k = Number(match[1]);
  const n = Number(match[2]);
  if (!Number.isSafeInteger(k) || !Number.isSafeInteger(n) || n < 1 || k >= n) {
    throw new Error(`--task-shard "${shardArg}": k and n must be safe integers, n must be >= 1, and k must be < n`);
  }
  return { tasks: candidates.filter((_, i) => i % n === k), shard: { index: k, count: n } };
}
