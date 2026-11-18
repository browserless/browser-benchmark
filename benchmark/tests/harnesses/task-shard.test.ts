// Tests task-shard.ts's --task-shard <k>/<n> filter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTaskShard } from '../../harnesses/task-shard.js';

test('applyTaskShard: undefined shardArg returns the candidates unchanged', () => {
  const items = [1, 2, 3];
  const result = applyTaskShard(items, undefined);
  assert.equal(result.tasks, items);
  assert.equal(result.shard, undefined);
});

test('applyTaskShard: returns the parsed shard identity with the selected items', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(applyTaskShard(items, '0/2'), {
    tasks: ['a', 'c', 'e'],
    shard: { index: 0, count: 2 },
  });
  assert.deepEqual(applyTaskShard(items, '1/2'), {
    tasks: ['b', 'd'],
    shard: { index: 1, count: 2 },
  });
});

test('applyTaskShard: every shard of n together covers every item exactly once', () => {
  const items = Array.from({ length: 11 }, (_, i) => i);
  const shards = [0, 1, 2, 3, 4].map((k) => applyTaskShard(items, `${k}/5`).tasks);
  assert.deepEqual(
    shards.flat().sort((a, b) => a - b),
    items,
  );
});

test('applyTaskShard: throws on a malformed shard string', () => {
  assert.throws(() => applyTaskShard([1, 2, 3], 'not-a-shard'));
  assert.throws(() => applyTaskShard([1, 2, 3], '1'));
  assert.throws(() => applyTaskShard([1, 2, 3], '1/'));
  assert.throws(() => applyTaskShard([1, 2, 3], `0/${'9'.repeat(400)}`));
});

test('applyTaskShard: throws when k >= n', () => {
  assert.throws(() => applyTaskShard([1, 2, 3], '2/2'));
  assert.throws(() => applyTaskShard([1, 2, 3], '5/2'));
});

test('applyTaskShard: throws when n < 1', () => {
  assert.throws(() => applyTaskShard([1, 2, 3], '0/0'));
});
