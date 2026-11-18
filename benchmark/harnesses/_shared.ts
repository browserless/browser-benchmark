// Shared helpers for autonomous-hosted Track 2 harnesses whose vendor SDK takes only a single prompt string.
import type { Task } from '../../shared/results-schema.js';

// Shared so budget.ts's worst-case projection can't drift from what harnesses actually request.
export const MAX_AGENT_STEPS = 20;

// The judge rejects answers over MAX_CONCISE_ANSWER_CHARS so a pasted page that happens to contain the expected
// value can't pass. Every agent gets the same request for a short answer, so that limit measures whether it found
// the answer rather than how much it chose to write.
export const BRIEF_ANSWER_INSTRUCTION =
  'When you report the result, give a short final answer of one sentence or less, with no extra context.';

// The instruction every harness sends, whichever field its vendor API takes it in.
export function taskPrompt(task: Task): string {
  return `${task.description}\n${BRIEF_ANSWER_INSTRUCTION}`;
}

// Folds startingUrl into the prompt for vendors with no structured URL param, so every harness starts from the same page.
export function promptWithStartingUrl(task: Task): string {
  return `${taskPrompt(task)}\nStarting URL: ${task.startingUrl}`;
}
