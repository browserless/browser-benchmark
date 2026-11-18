// Tests the prompt every Track 2 harness sends, so all agents get the same brevity request.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { BRIEF_ANSWER_INSTRUCTION, promptWithStartingUrl, taskPrompt } from '../../harnesses/_shared.js';
import type { Task } from '../../../shared/results-schema.js';

const TASK: Task = {
  id: 'test-task',
  description: "On Wikipedia's 'Web browser' article, find and report who created the first web browser.",
  startingUrl: 'https://en.wikipedia.org/wiki/Web_browser',
  shape: 'read',
};

test('taskPrompt adds the brief-answer request after the task instruction', () => {
  assert.equal(taskPrompt(TASK), `${TASK.description}\n${BRIEF_ANSWER_INSTRUCTION}`);
});

test('promptWithStartingUrl keeps the brief-answer request and adds the starting URL', () => {
  assert.equal(
    promptWithStartingUrl(TASK),
    `${TASK.description}\n${BRIEF_ANSWER_INSTRUCTION}\nStarting URL: https://en.wikipedia.org/wiki/Web_browser`,
  );
});

test('no harness sends the bare task description to its agent', async () => {
  const dir = new URL('../../harnesses/', import.meta.url);
  const harnesses = [
    'anchor-browser',
    'browser-use-cloud',
    'browserbase-agents',
    'browserless-agent',
    'firecrawl-agent',
    'notte',
  ];
  for (const name of harnesses) {
    const source = await readFile(new URL(`${name}.ts`, dir), 'utf8');
    assert.doesNotMatch(source, /task\.description/, `${name}.ts should build its prompt with taskPrompt()`);
    assert.match(source, /taskPrompt\(task\)|promptWithStartingUrl\(task\)/, `${name}.ts should use the shared prompt`);
  }
  // A new harness file must be added to the list above.
  const files = (await readdir(dir)).filter((file) => file.endsWith('.ts'));
  const nonHarness = [
    '_shared',
    'aggregate',
    'budget',
    'hn-ground-truth',
    'index',
    'judge',
    'llm-pricing',
    'poll',
    'rate-limit',
    'session-cost',
    'step-cost',
    'task-shard',
    'timing',
    'types',
  ];
  assert.deepEqual(
    files
      .map((file) => file.replace(/\.ts$/, ''))
      .filter((name) => !nonHarness.includes(name))
      .sort(),
    [...harnesses].sort(),
  );
});
