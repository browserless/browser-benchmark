import { test } from 'node:test';
import assert from 'node:assert/strict';
import tasksFile from '../../tasks/agentic-tasks.json' with { type: 'json' };
import { taskSchema } from '../../../shared/results-schema.js';
import { HARNESSES } from '../../harnesses/index.js';
import { projectTrack2Budget } from '../../harnesses/budget.js';

test('Track 2 default core contains 15 unique independently scored tasks', () => {
  const defaultIds = tasksFile.default_task_ids;
  assert.equal(defaultIds.length, 15);
  assert.equal(new Set(defaultIds).size, defaultIds.length);
  const byId = new Map(tasksFile.tasks.map((task) => [task.id, task]));
  const defaults = defaultIds.map((id) => byId.get(id));
  assert.ok(defaults.every(Boolean));
  for (const task of defaults) taskSchema.parse(task);
  assert.ok(defaults.every((task) => task!.groundTruth || task!.dynamicGroundTruth));
  assert.ok(defaults.every((task) => task!.shape !== 'artifact'));
});

test('Track 2 default one-trial core does not exceed a quantified assumed-plan allocation', () => {
  const projections = projectTrack2Budget(HARNESSES, tasksFile.default_task_ids.length, 1);
  assert.ok(projections.every((projection) => projection.verdict !== 'over'));
});
