// Scores a Track 2 TaskResult only against independently supplied ground truth or returned artifact bytes.
import type { Task, TaskResult } from '../../shared/results-schema.js';

const MAX_CONCISE_ANSWER_CHARS = 300;

// Normalizes typographic punctuation (curly quotes, dashes, nbsp) so an agent's verbatim copy still matches an ASCII groundTruth.
function normalizeTypography(s: string): string {
  return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/ /g, ' ');
}

// Word-boundary match, not plain .includes(), so short groundTruth ("MIT", "420") doesn't match inside an
// unrelated word/number; '.'/'-' aren't boundaries so answers like "3.4 miles." still match.
function matchesOne(output: string, groundTruth: string): boolean {
  const escaped = normalizeTypography(groundTruth.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<!\\w)${escaped}(?!\\w)`, 'i');
  return pattern.test(output);
}

// groundTruth can be an array since some facts have multiple standard-correct renderings (transliteration, units) — any match counts.
function scoresAgainstGroundTruth(output: string, groundTruth: string | string[]): boolean {
  const trimmedOutput = normalizeTypography(output.trim());
  if (trimmedOutput.length > MAX_CONCISE_ANSWER_CHARS) return false;
  const variants = Array.isArray(groundTruth) ? groundTruth : [groundTruth];
  return variants.some((variant) => matchesOne(trimmedOutput, variant));
}

export function hasExecutionEvidence(result: TaskResult): boolean {
  return (
    (result.stepsTaken ?? 0) > 0 ||
    result.providerRunId !== undefined ||
    result.sessionRecordingUrl !== undefined ||
    result.finalUrl !== undefined ||
    (result.artifactBytesDetected?.length ?? 0) > 0
  );
}

export async function judge(task: Task, result: TaskResult, resolvedDynamicGroundTruth?: string): Promise<boolean> {
  if (result.errorType !== 'none') return false;
  if (!hasExecutionEvidence(result)) return false;

  // Magic-byte check, not the agent's own claim; never falls through to the text-based checks below.
  if (task.shape === 'artifact') {
    const expected: Array<'png' | 'jpeg' | 'pdf'> = task.expectedArtifact ? [task.expectedArtifact] : ['png', 'jpeg'];
    return (result.artifactBytesDetected ?? []).some((kind) => expected.includes(kind));
  }

  if (!result.output) return false;

  if (task.groundTruth) {
    return scoresAgainstGroundTruth(result.output, task.groundTruth);
  }

  if (task.dynamicGroundTruth === 'hn-top-story') {
    if (!resolvedDynamicGroundTruth) throw new Error(`dynamic ground truth was not captured before task ${task.id}`);
    return scoresAgainstGroundTruth(result.output, resolvedDynamicGroundTruth);
  }
  throw new Error(`task ${task.id} has no independent scoring rule`);
}
