// Tests judge.ts's ground-truth scoring, including the conciseness guard against the substring-match exploit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../../harnesses/judge.js';
import type { Task, TaskResult } from '../../../shared/results-schema.js';

const TASK: Task = {
  id: 'wikipedia-browser-inventor',
  description: 'find who created the first web browser',
  startingUrl: 'https://en.wikipedia.org/wiki/Web_browser',
  groundTruth: 'Tim Berners-Lee',
  shape: 'read',
};

function result(output: string): TaskResult {
  return { success: true, executionTimeS: 1, stepsTaken: 1, errorType: 'none', output };
}

test('judge: a concise, correct answer scores against groundTruth without any network call', async () => {
  const scored = await judge(TASK, result('The first web browser was created by Tim Berners-Lee.'));
  assert.equal(scored, true);
});

test('judge: a concise, wrong answer fails', async () => {
  const scored = await judge(TASK, result('The first web browser was created by Marc Andreessen.'));
  assert.equal(scored, false);
});

test('judge: a large content dump that incidentally contains the ground truth does not score as correct', async () => {
  // regression: a huge pasted excerpt that happens to contain the ground truth must not be credited as an answer
  const dump = 'Lorem ipsum '.repeat(50) + 'Tim Berners-Lee' + ' dolor sit amet '.repeat(50);
  assert.ok(dump.length > 300);
  const scored = await judge(TASK, result(dump));
  assert.equal(scored, false);
});

test('judge: a short groundTruth does not match as a substring of an unrelated longer word', async () => {
  const task: Task = { ...TASK, groundTruth: 'MIT' };
  const scored = await judge(task, result('React is licensed under Apache 2.0, as submitted in the repo.'));
  assert.equal(scored, false);
});

test('judge: a short groundTruth does not match inside a different word that happens to contain it', async () => {
  const task: Task = { ...TASK, groundTruth: 'Yes' };
  const scored = await judge(task, result('No interaction was found. Keep an eye on side effects; your eyes...'));
  assert.equal(scored, false);
});

test('judge: a numeric groundTruth does not match as a prefix of a longer number', async () => {
  const task: Task = { ...TASK, groundTruth: '420' };
  const scored = await judge(task, result('Dan Marino threw for 4200 yards in his best season.'));
  assert.equal(scored, false);
});

test('judge: a decimal groundTruth does not match inside a longer decimal', async () => {
  const task: Task = { ...TASK, groundTruth: '3.4' };
  const scored = await judge(task, result('The area covers 23.4 square miles total.'));
  assert.equal(scored, false);
});

test('judge: a hyphenated groundTruth does not match as a suffix of a longer number', async () => {
  const task: Task = { ...TASK, groundTruth: '21-9' };
  const scored = await judge(task, result('His record was 121-9 across all promotions.'));
  assert.equal(scored, false);
});

test('judge: word-boundary matching still accepts the real answer followed by sentence punctuation', async () => {
  const task: Task = { ...TASK, groundTruth: '21-9' };
  const scored = await judge(task, result('His final record was 21-9.'));
  assert.equal(scored, true);
});

test('judge: a curly (typographic) apostrophe in the output still matches a straight-apostrophe groundTruth', async () => {
  const task: Task = { ...TASK, groundTruth: "Kathryn O'Shea-Evans" };
  const scored = await judge(task, result('The author is Kathryn O’Shea-Evans.'));
  assert.equal(scored, true);
});

test('judge: an array groundTruth matches on any one accepted spelling variant', async () => {
  const task: Task = { ...TASK, groundTruth: ['Lee Byung-chull', 'Lee Byung-chul'] };
  assert.equal(await judge(task, result('Samsung was founded by Lee Byung-chull.')), true);
  assert.equal(await judge(task, result('Samsung was founded by Lee Byung-chul.')), true);
  assert.equal(await judge(task, result('Samsung was founded by someone else entirely.')), false);
});

test("judge: an artifact task scores on real detected bytes, not the agent's text claim", async () => {
  const task: Task = { ...TASK, groundTruth: undefined, shape: 'artifact' };
  const claimedSuccess: TaskResult = {
    success: true,
    executionTimeS: 1,
    stepsTaken: 1,
    errorType: 'none',
    output: 'I took the screenshot and it looks great.',
    // No artifactBytesDetected — this is exactly the "agent hallucinates success" case the byte check exists for.
  };
  assert.equal(await judge(task, claimedSuccess), false);

  const realBytes: TaskResult = { ...claimedSuccess, artifactBytesDetected: ['png'] };
  assert.equal(await judge(task, realBytes), true);
});

test('judge: a PDF task is not credited by an incidental screenshot (wrong artifact kind)', async () => {
  // regression: Kernel's computer_action screenshots on every step, so a PDF task can produce an incidental PNG
  const task: Task = { ...TASK, groundTruth: undefined, shape: 'artifact', expectedArtifact: 'pdf' };
  const pngOnly: TaskResult = {
    success: true,
    executionTimeS: 1,
    stepsTaken: 1,
    errorType: 'none',
    output: 'Done.',
    artifactBytesDetected: ['png'],
  };
  assert.equal(await judge(task, pngOnly), false);

  const withRealPdf: TaskResult = { ...pngOnly, artifactBytesDetected: ['png', 'pdf'] };
  assert.equal(await judge(task, withRealPdf), true);
});

test('judge: a screenshot task (no expectedArtifact) accepts either png or jpeg', async () => {
  const task: Task = { ...TASK, groundTruth: undefined, shape: 'artifact' };
  assert.equal(
    await judge(task, {
      success: true,
      executionTimeS: 1,
      errorType: 'none',
      output: '',
      artifactBytesDetected: ['jpeg'],
    }),
    true,
  );
  assert.equal(
    await judge(task, {
      success: true,
      executionTimeS: 1,
      errorType: 'none',
      output: '',
      artifactBytesDetected: ['pdf'],
    }),
    false,
  );
});

test('judge: an artifact task still fails on errorType even with bytes detected', async () => {
  const task: Task = { ...TASK, groundTruth: undefined, shape: 'artifact' };
  const scored = await judge(task, {
    success: false,
    executionTimeS: 1,
    stepsTaken: 1,
    errorType: 'timeout',
    artifactBytesDetected: ['pdf'],
  });
  assert.equal(scored, false);
});

test('judge: errorType other than none never reaches judging', async () => {
  const scored = await judge(TASK, { success: false, executionTimeS: 1, stepsTaken: 0, errorType: 'timeout' });
  assert.equal(scored, false);
});

test('judge: no output at all never scores as correct', async () => {
  const scored = await judge(TASK, { success: true, executionTimeS: 1, stepsTaken: 1, errorType: 'none' });
  assert.equal(scored, false);
});

test('judge: a correct-looking answer without provider execution evidence does not pass', async () => {
  assert.equal(
    await judge(TASK, {
      success: true,
      executionTimeS: 1,
      errorType: 'none',
      output: 'Tim Berners-Lee',
    }),
    false,
  );
});

test('judge: dynamic ground truth must be captured before the task runs', async () => {
  const task: Task = { ...TASK, groundTruth: undefined, dynamicGroundTruth: 'hn-top-story' };
  await assert.rejects(() => judge(task, result('A current title')), /not captured before task/);
  assert.equal(await judge(task, result('A current title'), 'A current title'), true);
});

test('judge: ungrounded text tasks are rejected instead of plausibility-scored', async () => {
  const task: Task = { ...TASK, groundTruth: undefined };
  await assert.rejects(() => judge(task, result('I completed the task')), /no independent scoring rule/);
});
