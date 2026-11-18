// Converts Claude token usage to USD. No current harness populates these fields, but kept since it's
// cheap, tested, generic infra for any future one that does.
// claude-sonnet-5 rates: $3/$15 per MTok in/out standard, $2/$10 introductory through 2026-08-31. Cache
// reads bill at 0.1x input, writes at 1.25x (default 5-minute TTL).
const INTRO_PRICING_CUTOFF = new Date('2026-08-31T23:59:59Z');

const STANDARD_USD_PER_INPUT_TOKEN = 3 / 1_000_000;
const STANDARD_USD_PER_OUTPUT_TOKEN = 15 / 1_000_000;
const INTRO_USD_PER_INPUT_TOKEN = 2 / 1_000_000;
const INTRO_USD_PER_OUTPUT_TOKEN = 10 / 1_000_000;

const CACHE_READ_MULTIPLIER = 0.1;
const CACHE_WRITE_MULTIPLIER = 1.25;

export function computeLlmCostUsd(
  inputTokens: number,
  outputTokens: number,
  cacheCreationInputTokens = 0,
  cacheReadInputTokens = 0,
  now: Date = new Date(),
): number {
  const introActive = now <= INTRO_PRICING_CUTOFF;
  const perInputToken = introActive ? INTRO_USD_PER_INPUT_TOKEN : STANDARD_USD_PER_INPUT_TOKEN;
  const perOutputToken = introActive ? INTRO_USD_PER_OUTPUT_TOKEN : STANDARD_USD_PER_OUTPUT_TOKEN;
  return (
    inputTokens * perInputToken +
    outputTokens * perOutputToken +
    cacheCreationInputTokens * perInputToken * CACHE_WRITE_MULTIPLIER +
    cacheReadInputTokens * perInputToken * CACHE_READ_MULTIPLIER
  );
}
