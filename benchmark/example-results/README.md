# Example Track 1 results

A real (not synthetic) Track 1 output, kept here to show the shape of the results file — the
`run_metadata` header, then one row per provider × stealth tier × target — without requiring a full run.
This historical example predates the current shared result contract; it is not a publication input.

- `track1-example.jsonl` — the raw output `run-infrastructure.ts` writes (same format as `results/*.jsonl`,
  which is gitignored since it's run output, not source).
- `track1-example-analysis.txt` — `analyze.ts`'s rendered table for the same file.

Generated 2026-08-05 against every provider (including Steel, whose account was mid-billing-issue at the
time — see below). The equivalent command in the current repository layout is:

```bash
npm run benchmark:infrastructure -- \
  --target wikipedia-web-browser --target etsy-listing --target amazon-product \
  --n 1 --concurrency 1
```

The two `browserless`/`full` rows don't come from the same run as the other rows: that cell was re-run twice
later the same day, after two code changes, and spliced in. They are therefore **not comparable** with the other
providers' rows in this example; use the published files in `official_results/` for comparisons. The changes
were:

1. A fix to `waitForContent`'s per-call timeout. The original `etsy-listing` run predated it and showed
   `fullRoundTripMs: 238495` against `sessionReadyMs: 54714` + `navigationMs: 2917` — that ~180s gap was a
   real bug (an unbounded `page.content()` poll over a residential-proxied connection), not a property of
   Browserless's stealth flow.
2. Stealth-config improvements to `providers/browserless.ts`: `blockAds`, `blockConsentModals`, `humanlike`, and
   explicit proxy country/stickiness, plus waiting out a solved challenge's own follow-up navigation instead
   of only surviving it as a race. `etsy-listing` dropped again, from `62667ms` to `13903ms`.

## At a glance

One row per provider × stealth tier × target, from the single iteration each cell ran. Session
Ready/Navigation/Full Round Trip are that one iteration's real per-session timing (from
`firstBatch.iterations[0]`) — not the aggregated stats `analyze.ts` reports, which are `n/a` here; see below
for why.

| Provider        | Stealth | Target                | Antibot  | Outcome  | Session Ready | Navigation | Full Round Trip | Note                                                                                 |
| --------------- | ------- | --------------------- | -------- | -------- | ------------- | ---------- | --------------- | ------------------------------------------------------------------------------------ |
| browserless     | none    | wikipedia-web-browser | —        | bypassed | 2043ms        | 1288ms     | 3961ms          |                                                                                      |
| browserless     | full    | etsy-listing          | datadome | bypassed | 7651ms        | 5445ms     | 13903ms         |                                                                                      |
| browserless     | full    | amazon-product        | akamai   | bypassed | 13303ms       | 6622ms     | 22282ms         |                                                                                      |
| browserbase     | none    | wikipedia-web-browser | —        | bypassed | 2969ms        | 741ms      | 4195ms          |                                                                                      |
| browserbase     | full    | etsy-listing          | datadome | bypassed | 1802ms        | 3311ms     | 5859ms          |                                                                                      |
| browserbase     | full    | amazon-product        | akamai   | bypassed | 2956ms        | 5163ms     | 9906ms          |                                                                                      |
| hyperbrowser    | none    | wikipedia-web-browser | —        | bypassed | 1745ms        | 660ms      | 2930ms          |                                                                                      |
| hyperbrowser    | full    | etsy-listing          | datadome | blocked  | 1351ms        | 973ms      | 33152ms         | expected content absent after 30000ms: "Linen Sheer Cafe Cur…                        |
| hyperbrowser    | full    | amazon-product        | akamai   | failed   | 1226ms        | —          | 31688ms         | Navigation timeout of 30000 ms exceeded                                              |
| anchorbrowser   | none    | wikipedia-web-browser | —        | bypassed | 3677ms        | 507ms      | 4917ms          |                                                                                      |
| anchorbrowser   | full    | etsy-listing          | datadome | bypassed | 3903ms        | 3982ms     | 12905ms         |                                                                                      |
| anchorbrowser   | full    | amazon-product        | akamai   | failed   | 6518ms        | —          | 37220ms         | Navigation timeout of 30000 ms exceeded                                              |
| steel           | none    | wikipedia-web-browser | —        | failed   | —             | —          | 691ms           | Account is out of credits. Add funds to continue.                                    |
| steel           | full    | etsy-listing          | datadome | failed   | —             | —          | 330ms           | Launch requires at least $10 in paid balance to use CAPTCHA solving or Steel proxies |
| steel           | full    | amazon-product        | akamai   | failed   | —             | —          | 225ms           | Launch requires at least $10 in paid balance to use CAPTCHA solving or Steel proxies |
| kernel          | none    | wikipedia-web-browser | —        | bypassed | 1217ms        | 359ms      | 1909ms          |                                                                                      |
| kernel          | full    | etsy-listing          | datadome | blocked  | 887ms         | 355ms      | 32136ms         | expected content absent after 30000ms: "Linen Sheer Cafe Cur…                        |
| kernel          | full    | amazon-product        | akamai   | bypassed | 2327ms        | 2152ms     | 5446ms          |                                                                                      |
| notte           | none    | wikipedia-web-browser | —        | bypassed | 2600ms        | 427ms      | 3667ms          |                                                                                      |
| notte           | full    | etsy-listing          | datadome | blocked  | 2584ms        | 2114ms     | 35757ms         | expected content absent after 30000ms: "Linen Sheer Cafe Cur…                        |
| notte           | full    | amazon-product        | akamai   | bypassed | 2467ms        | 6654ms     | 10693ms         |                                                                                      |
| browserusecloud | none    | wikipedia-web-browser | —        | bypassed | 1606ms        | 487ms      | 2617ms          |                                                                                      |
| browserusecloud | full    | etsy-listing          | datadome | bypassed | 1398ms        | 2545ms     | 4715ms          |                                                                                      |
| browserusecloud | full    | amazon-product        | akamai   | blocked  | 1273ms        | 599ms      | 32799ms         | expected content absent after 30000ms: "Bike Lock Heavy Duty…"                       |

`—` means that timer never started: `navigationMs` is unset when navigation itself never completed (a
timeout, or the session failing before navigation), and Session Ready/Navigation are both unset when the
session never got created at all (Steel's billing rejections, both tiers).

## Speed ranking

Ranked by Full Round Trip, fastest first, **within each target only** — different targets have very
different page weight and antibot behavior, so pooling `wikipedia-web-browser` with `etsy-listing` into one
ranking would compare different things as if they were the same. `blocked`/`failed` rows are excluded
entirely: a block's time reflects hitting the 30s content-timeout, and a failure's reflects however long it
took to error out — neither is the provider's speed, and ranking them in would flatter or unfairly punish
whoever happened to give up fastest. Full Round Trip is a wall-clock total measured independently
start-to-finish in both navigation models, so it's a fair comparison even between `browserless` (server-side
navigation) and everyone else (client-side) — see the Nav column above and `README.md`'s Stealth measurement
section.

**none / wikipedia-web-browser** (baseline, no antibot)

1. kernel — 1909ms
2. browserusecloud — 2617ms
3. hyperbrowser — 2930ms
4. notte — 3667ms
5. browserless — 3961ms
6. browserbase — 4195ms
7. anchorbrowser — 4917ms

**full / etsy-listing** (datadome)

1. browserusecloud — 4715ms
2. browserbase — 5859ms
3. anchorbrowser — 12905ms
4. browserless — 13903ms

**full / amazon-product** (akamai)

1. kernel — 5446ms
2. browserbase — 9906ms
3. notte — 10693ms
4. browserless — 22282ms

Take this as directional, not definitive: it's `n=1` per cell — a single real attempt each, not an average.
Browserless still placed last in both `full` rankings here, but by a much smaller margin on `etsy-listing`
(13903ms vs. anchorbrowser's 12905ms, a near-tie) than on `amazon-product` (22282ms vs. notte's 10693ms) —
and its own two numbers swing by nearly 2x on a single provider across two targets. That swing, more than the
ranking position itself, is the real takeaway of an `n=1` sample: this reflects one real attempt each, not a
proven average, and Browserless's BQL mutation doing proxy+solve+navigate server-side in one round trip is
architecturally sensitive to per-request conditions in a way a purely client-side `page.goto` isn't. A run
worth ranking with real confidence needs `--n 10` across many iterations, not one.

## What this is not

This is **not** a statistically meaningful benchmark run. `--n 1` (one iteration per cell) means every
iteration lands in `firstBatch` rather than the steady-state sample that stats are computed from — so the _aggregated_
`sessionReady`/`navigation`/`fullRoundTrip` stats all come back `null`, and `analyze.ts` prints `n/a` for
Mean RTT on every row. The table above still shows real numbers because those are the raw per-iteration
timings, not the aggregates — that split is the documented behavior at `n <= concurrency` (see `summarize()`
in `providers/runner.ts`), not a bug. A run worth drawing conclusions from needs `--n 10` (the default) at
minimum; see `BUDGET.md` before running that against every provider, since it's real vendor spend, not free.

It's also a single point in time. In particular, the Steel rows reflect that account being out of credits
and blocked on a $10 paid-balance requirement at the moment this was generated — that's an account/billing
state, not a fixed property of Steel's implementation, and will read differently once resolved. Similarly, a
`blocked` result (e.g. hyperbrowser/kernel/notte against `etsy-listing`, browserusecloud against
`amazon-product`) means that specific attempt didn't get through Datadome/Akamai that time, not that the
provider's stealth mode never works — see `README.md`'s Stealth measurement section for why `bypassRate` at
real sample sizes, not a single attempt, is the number that means something.
