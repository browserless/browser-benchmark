# Benchmark methodology

Browser Benchmark compares managed browser infrastructure and hosted browser agents using two separate tracks. This document is the canonical public explanation of how those tracks are designed, measured, scored, and published. It is intentionally more detailed than the website's About page, while leaving provider setup, command flags, and budget operations to the other repository guides.

## What the benchmark is trying to answer

The project separates two questions that are often blurred together:

1. **Track 1 — Infrastructure:** How quickly and reliably can a provider create a browser session, load a real page, and reach its expected content under ordinary and stealth conditions?
2. **Track 2 — Agents:** Can a provider's hosted browser agent complete a real web task correctly, consistently, and within a bounded amount of time?

The tracks do not share a composite score. A fast browser session is not the same product capability as a successful autonomous task, and combining them would hide the trade-offs the benchmark is meant to expose.

## Scope at a glance

|                    | Track 1 — Infrastructure                                                                                                      | Track 2 — Agents                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Compared products  | 9 managed browser providers                                                                                                   | 6 autonomous hosted-agent products                                 |
| Versioned inputs   | 33 baseline pages. Monthly published runs sample 35 protected pages (5 per category). The curated protected set has 39 pages. | 15 independently scored core tasks from a 50-task inventory        |
| Default repetition | 10 iterations per cell                                                                                                        | 1 trial per task; increase only when plan allocations allow        |
| Main outcomes      | Reliability, latency, consistency, and projected cost                                                                         | Judged success, successful-task time, timeouts, and available cost |
| Concurrency        | 1 and 5 sessions                                                                                                              | Sequential within a harness; harnesses run independently           |
| Published data     | One JSONL row per provider/target/configuration cell                                                                          | Trial rows plus task, harness, and task-shape aggregates           |

Track 1 currently includes Browserless, Browserbase, Hyperbrowser, Anchor Browser, Steel, Kernel, Notte, Browser Use Cloud, and Driver. Track 2 includes the hosted agents from Anchor Browser, Browserbase, Browserless, Firecrawl, Notte, and Browser Use Cloud. Every Track 2 harness is `autonomous-hosted`: the vendor's own product performs the reasoning rather than a shared external model driving each provider's low-level browser primitive.

The checked-in input definitions are the authority for exact coverage:

- [`tasks/baseline-targets.json`](tasks/baseline-targets.json): 33 current baseline pages. The published October 2026 run used 34 baseline pages.
- [`tasks/protected-targets.json`](tasks/protected-targets.json): 39 curated protected pages, used when a run omits `--snapshot`.
- [`corpus/snapshots/`](corpus/snapshots/): monthly protected samples. October 2026 and November 2026 each contain 35 targets, 5 from each of 7 categories. The published October run evaluated that 35-target snapshot.
- [`tasks/agentic-tasks.json`](tasks/agentic-tasks.json)
- [`tasks/README.md`](tasks/README.md), which documents every target and task

## Track 1: browser infrastructure

### Test matrix

Track 1 runs a matrix of provider, stealth tier, target, concurrency, and iteration. The default pairing is:

- `none` stealth against the `baseline` target set
- `full` stealth against the `protected` target set
- concurrency `1` and `5`
- 10 iterations per cell

The CLI can run control cells, such as no-stealth against a protected target, but those overrides are recorded in run metadata rather than silently mixed with the default comparison.

The baseline set contains real unprotected pages with varied page weight and rendering behavior. It measures session and navigation performance without treating a one-kilobyte placeholder page as representative of browser work.

The protected set contains real pages behind seven bot-defense families. Coverage is deliberately spread across multiple defenses so a provider cannot score well by handling only one vendor. Coverage is not uniform, so per-defense figures always need their target counts; a category backed by only a few targets is supporting evidence, not a universal rate. A published monthly run evaluates the committed snapshot for that month, which currently takes 5 targets from each of the 7 categories (35 pages). The curated `protected-targets.json` list of 39 pages remains the fallback protected set when `--snapshot` is omitted. The October 2026 published results used the 35-target October snapshot, not the full 39-page curated list.

### One iteration

For most providers, a Track 1 iteration performs this sequence:

1. Request a new provider session using the selected stealth configuration.
2. Connect with Puppeteer and use the session's own first tab (a new one only if the session opened none). The
   runner applies no viewport emulation: each page keeps the window size its provider chose, as the providers'
   own connection guides do, since an emulated viewport smaller than the window is a documented bot signal.
3. Record `sessionReadyMs` once the page is usable.
4. Navigate to the target and record `navigationMs` at `domcontentloaded`.
5. Poll the rendered page for the target's required `containsText` assertion.
6. Close the browser connection and provider session.
7. Record the full wall-clock round trip, including cleanup.

The content assertion is the success signal, not a successful HTTP status alone. Bot challenges frequently return HTTP 200, so a resolved navigation can still be a blocked result. Client-rendered pages also need time after `domcontentloaded`; the runner polls for the tier's content window rather than checking the DOM once. A target response of HTTP 429 or 5xx is classified immediately as an infrastructure failure instead of being mislabeled as a content block; the diagnostic records its status, final URL, and page title.

Every provider in a stealth tier gets the same two deadlines: a navigation deadline to reach `domcontentloaded`, then a content window.

| Tier   | Navigation | Content window |
| ------ | ---------- | -------------- |
| `none` | 30 seconds | 30 seconds     |
| `full` | 60 seconds | 120 seconds    |

`full` gets more of both because protected targets run through residential proxies and challenge solvers. A navigation timeout is a failure for every provider, never a condition to recover from. Challenge solving happens inside the content window, whether the provider does it on its own side or, like Browserless's full-stealth path, through an explicit API call. Browserless runs over BrowserQL rather than CDP: after navigation it checks for a challenge, polls for content, and checks for a challenge again every 5 seconds until the window closes, paying for at most one successful solve. A solve that is still running when the window closes ends the iteration as blocked. Its per-call timeout matches the CDP providers' (90 seconds), and opening its connection is bounded by the same 90 seconds so a queued connection fails one iteration instead of hanging the run. The exact settings are recorded in run metadata as `browserlessRecoveryPolicy`. Browserless's full tier also enables ad and consent-banner blocking that other adapters don't; see [Known limitations](#known-limitations).

The benchmark distinguishes three outcomes:

- **Reached content:** the expected real-page text appeared.
- **Blocked:** navigation completed, but the assertion did not appear before the deadline.
- **Failed:** an infrastructure error prevented a usable result, such as a timeout, rejected connection, or provider error.

Rate limits get one retry policy, the same for every provider. When creating a session, connecting to it, or tearing it down returns HTTP 429 (or an error that says "too many requests" or "rate limit exceeded"), the runner waits and tries again: up to six retries, starting at 5 seconds and doubling, with random jitter, each wait capped at 5 minutes. That is about 5 minutes of waiting in all, sized for the longest documented window (Notte's per-hour session quota). Connect is covered because providers without a session API, such as Browserless, report their rate limits there rather than on a create call. Provider SDKs' own automatic retries are turned off and no adapter has retry or pacing logic of its own. Plan usage caps, such as an exhausted unit allowance, are not rate limits and are not retried. Retry waits count toward `sessionReadyMs`, because a rate-limited session really takes that long to get; a 429 that outlasts the policy is a failure.

Blocked and failed attempts remain visible in reliability metrics. They are excluded from latency statistics because a challenge page or immediate error can be fast and would otherwise make an unsuccessful provider look artificially quick.

### Cold start, steady state, and concurrency

Concurrency `1` opens one session at a time. Concurrency `5` opens batches of five, so session-ready time includes queueing and contention under a small parallel workload.

The first batch is stored separately as `firstBatch`. With the default 10 iterations, steady-state latency and reliability statistics use the remaining 9 observations at concurrency 1 or the remaining 5 at concurrency 5. If a smoke test has no later batch, the runner falls back to its full sample so failures do not disappear. This separation preserves the isolated cold start at concurrency 1 and the first contended batch at concurrency 5 without letting either dominate the repeated-run distribution.

Each row preserves mean, median, standard deviation, minimum, and maximum latency for successful steady-state iterations. The public site primarily compares per-target medians and shows the number of iterations and targets behind each aggregate.

### Multi-page sessions

The default Track 1 scenario remains one page per session. That keeps historical snapshots comparable, but it also weights `fullRoundTripMs` toward session startup: every measured page pays `sessionReadyMs` again.

A second, provider-neutral scenario measures a realistic multi-step workflow without raising the concurrency burst. `--scenario multi-page` opens one session, then visits 3 to 5 baseline pages in catalog order on the same tab. `--pages-per-session` defaults to 4. The same concurrency levels, `1` and `5`, still apply: concurrency 5 opens five of these sessions at once, not five times as many pages in parallel.

Each multi-page session records:

- `sessionReadyMs` once, when the connected page is usable
- per-page `navigationMs` and page time, plus the same reached-content, blocked, and failed outcomes as the single-page path
- session-level `fullRoundTripMs` from session request through teardown
- `amortizedRoundTripMs`, the session wall clock divided by the number of pages that reached content

The runner continues through the remaining pages after a blocked or failed visit, so one bad page does not hide the rest of the session. Multi-page cells run only on the baseline set with stealth `none`. Protected and full-stealth work stays on the single-page path, including providers whose full-stealth transport is not CDP.

`--scenario both` writes single-page and multi-page rows into the same file. Rows without a `scenario` field, and rows marked `single-page`, remain the published ranking inputs. The website currently ignores `scenario: "multi-page"` rows so older snapshots and the public leaderboard stay unchanged until a dedicated multi-page release is published.

### Custom launch arguments capability check

The default Track 1 Speed baseline does not pass Chromium launch flags. Providers keep the window size and device scale they chose, so the published comparison stays provider-neutral and apples-to-apples.

A separate, opt-in capability check asks a different question: can this provider accept raw Chromium launch arguments, and does Chromium actually apply them? It is not part of the Speed leaderboard, monthly snapshots, or website rankings. Run it with `npm run benchmark:custom-launch`. The default `benchmark:infrastructure` command is unchanged.

The probe uses two standard flags whose effects are visible in the page:

- `--window-size=1366,768`, verified in-page with `window.outerWidth` and `window.outerHeight`
- `--force-device-scale-factor=2`, verified in-page with `window.devicePixelRatio`

Adapters declare support only when the provider session API documents a raw Chromium argument list. Viewport, screen, or window-size product settings are not treated as raw launch-arg support. For an adapter that exposes that parameter, the probe opens one default `none` session and one session with the two flags, both with Puppeteer viewport emulation disabled. It records `sessionReadyMs` and `fullRoundTripMs` for each session so startup with custom flags can be compared with default startup.

Each provider is classified as one of:

- `verified_supported`: the API accepts the flags and Chromium applies both, as verified in-page
- `accepted_not_applied`: the API accepts the launch-args parameter without error, but Chromium does not apply both flags
- `restricted`: the API rejects the flags, for example with an allowlist or unsupported-argument error
- `unsupported`: the provider session API does not expose raw Chrome launch arguments

A live result can depend on plan allowlists. Documented support is not treated as verified until the in-page checks pass. Probe failures that are not flag rejections, such as authentication or network errors, stay unclassified rather than being forced into one of the four outcomes. The command writes a JSON report under `results/` and prints a summary. Those files are not Track 1 JSONL rows and are not publication inputs.

### Track 1 metrics

**Reliability**

- `bypassRate`: share of measured iterations that reached the expected content
- `blockedRate`: share that reached a page but not the expected content
- `failureRate`: share that failed for infrastructure reasons
- session completion: share of targets with at least one usable result

**Latency**

- `sessionReadyMs`: session request through a usable new page
- `navigationMs`: navigation start through `domcontentloaded`, excluding any challenge solving afterward
- `fullRoundTripMs`: the complete wall clock from session request through teardown
- `amortizedRoundTripMs`: multi-page sessions only; session wall clock divided by pages that reached content
- consistency: standard deviation of successful full-round-trip measurements

All current providers report client-observed navigation timing. Historical rows may carry `navigationModel: "provider"`; those navigation values exclude part of the client network path and are not combined with client-observed navigation rankings. Full round trip remains client wall-clock time in either model.

**Cost**

Track 1 uses the versioned [`pricing.json`](pricing.json) snapshot and reports:

- measured cost for one session at the benchmark account's assumed plan
- projected cost for 1,000 sessions at the configured at-scale plan
- a fixed 10-minute-session reference cost

Full-stealth cost includes measured proxy bytes and CAPTCHA solves when the provider exposes them; missing telemetry is never priced as zero. Browserless's BrowserQL path measures its bytes over a CDP connection opened with `reconnect()`.

How costs are priced:

- Session time follows each provider's billing rules (`session_billing` in `pricing.json`): billing increment, per-session minimum and per-session fee.
- Projections (per-1,000 figures and the spend projector) price each session for at least 60 seconds; per-session figures keep the measured length.
- The spend projector uses each provider's cheapest published plan for the chosen concurrency and volume: the plan fee plus usage beyond what it includes.
- Where a run didn't record proxy bandwidth (Browserless before November 2026), stealth cost uses the other providers' median on the same target and is marked estimated.
- Published results are repriced against the current `pricing.json` at build time; the JSONL keeps its as-run cost.

Cost figures are estimates from the versioned pricing model, not invoices or quotes.

### Regions and comparability

Track 1 latency is a client-to-provider round trip, so runner origin is part of the measurement. `BENCHMARK_REGION` is declared before a run and is written to both run metadata and every row. Provider-side compute region, when configurable, is recorded separately. Residential proxy geography is a third, independent dimension.

The scheduled benchmark measures baseline performance from US West, US East, and EU West. To control proxy and CAPTCHA spend, the routine protected/full-stealth run comes from US West; a manual full-coverage run can measure protected targets from every region.

Regional runs are never averaged into one latency number. A regional site view may display protected results borrowed from the same benchmark version's US West run when that region only measured baseline targets. The UI labels both the primary runner origin and the protected-result origin so the borrowed evidence is visible rather than presented as local measurement.

## Track 2: hosted browser agents

### Task set and execution

Track 2 keeps a 50-task versioned inventory, but its schema-version 19 default core contains 15 tasks that can be
scored independently under every provider's current API and fit the tightest configured monthly allocation. The core
currently covers:

- `read`: retrieve a concise, independently verifiable fact
- `form`: enter and submit structured data with an independently verifiable result

Each core task defines an ID, instruction, starting URL, shape, and independent scoring signal. Every harness sends its agent the same text: the task instruction, followed by a request for a short final answer of one sentence or less with no extra context. A harness whose API has no starting-URL field also appends the starting URL to that text. The default run gives every selected harness one trial per task. Each trial has a five-minute runner deadline. Harnesses with a provider stop operation invoke it on abort; if a provider cannot confirm cancellation, its shard stops after the timeout instead of beginning another paid task in parallel.

Harnesses run independently so one vendor failure does not stop the rest of the benchmark. Trials remain sequential within a harness to respect account limits; separate vendors can run concurrently. Scheduled runs shard the task set and later validate and merge every shard before publication.

### Judging

A trial with an execution error cannot pass. It must also contain provider execution evidence such as a run ID, step count, final URL, recording, or verified artifact bytes. Error-free outputs are then judged with an independent method:

1. **Versioned ground truth:** concise fact answers are normalized for typographic punctuation and matched at word boundaries. A task can allow several equivalent answers. An answer longer than 300 characters does not pass, so a pasted page that happens to contain the expected value cannot score; every agent is asked for a short answer, so the limit is not a hidden rule.
2. **Live ground truth:** intentionally dynamic answers are captured before any paid provider call, such as the current Hacker News top story, and the resolved value is preserved on the trial row.
3. **Artifact verification:** screenshots and PDFs must contain recognized file signatures. An agent's text claim that it created a file is not enough.

There is no plausibility-only LLM fallback. Ungrounded open-ended, transactional, search/filter, prompt-echo, and artifact tasks remain in the inventory for future work but are excluded from the default core until a common independent verifier or real artifact-return path exists.

Judge failures are tracked separately from agent failures. A judge outage is excluded from the success denominator instead of being counted as every provider getting the task wrong.

### Track 2 aggregates

Raw trial rows are the source of truth. The runner derives:

- per-task success rate and average successful execution time
- per-harness success rate, judge-error rate, average and p95 successful execution time, and timeout rate
- success and judge-error rates for each task shape
- cost fields only when all required components are available, plus explicit cost-coverage rate

Timing aggregates include judged successes only. Fast failures do not count as fast task completion. Artifact tasks are not part of the default core.

Track 2 cost coverage is intentionally incomplete. Hosted products expose different combinations of browser time, steps, tokens, credits, and monthly allocations, and several do not publish a defensible per-task USD conversion. The benchmark reports a cost only when it has every component needed by the selected pricing path. Unknown cost, token, or step values remain absent rather than becoming zero.

## Shared integrity rules

Both tracks follow the same evidence rules:

- **Versioned inputs:** changing a target, task, assertion, or price creates a repository diff and schema-version change where required.
- **Self-contained results:** every JSONL file begins with run metadata and includes the rows needed to interpret that run.
- **Recorded provenance:** timestamp, producing commit, dirty-worktree state, Node version, region, and relevant schema versions travel with the result.
- **No silent zeroes:** not measured, not exposed, and actual zero are different states.
- **Failure isolation:** one provider or harness failing does not discard another provider's completed rows.
- **Schema validation:** shared Zod schemas validate output at write, publish, and website-build boundaries.
- **Complete publication:** incomplete scheduled matrices and mismatched Track 2 shards fail instead of publishing partial aggregates.

The public site is a consumer of the committed result files, not a second source of benchmark numbers. It validates and aggregates the same JSONL rows at build time.

## Current implementation status

Both benchmark runners, all current provider adapters, schema validation, cost estimation, result publication, and the static leaderboard are implemented in this repository. Track 1 also has scheduled regional execution; its first public snapshot is the corrected October 2026 run. Track 2's runner, harnesses, judging, sharding, merging, and publication checks are implemented, but the repository does not yet point to an official Track 2 snapshot.

[`../official_results/latest.json`](../official_results/latest.json) is the machine-readable status authority: a filename identifies the current official snapshot for a track, while `null` means that no official result has been published for it yet. This avoids presenting development or example runs as benchmark findings.

## Publication and results

Ad-hoc runs are written to the ignored `results/` directory. Citable runs are copied into [`../official_results/`](../official_results/) only after validation. Publication refuses a run whose metadata does not confirm a clean producing worktree.

Two small files describe the public result set:

- [`../official_results/manifest.json`](../official_results/manifest.json) lists every published snapshot with its track, timestamp, commit, and filename.
- [`../official_results/latest.json`](../official_results/latest.json) points to the newest published file for each track. A `null` value means that track does not yet have an official result.

Track 1 regional files are published separately. Track 2's scheduled shards are not public results on their own: the merger verifies that the run ID, commit, schemas, task definitions, trial counts, and shard coverage agree, then recomputes all aggregate rows from raw trials and publishes one combined file.

## How to interpret the results

Start with the workload, not the overall rank:

- For ordinary automation, use the baseline target set and the runner region closest to your traffic.
- For protected sites, prioritize bypass and failure rates before comparing latency among providers that actually reached content.
- For parallel agents, compare concurrency 5 with concurrency 1 to see queueing and degradation.
- For hosted agents, compare success by task shape and inspect timeouts before using average task time.
- Treat a small target category or provisional sample as directional evidence.
- Recalculate from raw rows if your preferred weighting differs from the website; no hidden composite score prevents that.

## Known limitations

- Live websites, assertions, and bot defenses change. The optional target-health preflight is advisory and cannot prove a JavaScript-rendered page is healthy.
- Target coverage is broader than a single demo page but cannot represent every site, geography, or bot-defense configuration.
- Hosted-agent comparisons measure the complete vendor product, including its chosen model and orchestration. They do not isolate model quality from browser tooling.
- The five-minute Track 2 limit does not model multi-hour agents, and cancellation support differs by vendor.
- Pricing changes faster than code. Every result records its pricing schema, but readers should verify current vendor pricing before making a purchasing decision.
- Browserless maintains this benchmark and is one of the measured providers. Public code, raw result files, explicit caveats, and correction history are the controls for that conflict—not a claim of neutrality.
- Browserless's Track 1 full-stealth sessions also enable `blockAds`, `blockConsentModals` and `humanlike` (see `providers/browserless.ts`). Ad and cookie-consent blocking can stop a banner from hiding the text a target's `containsText` check looks for, which can raise Browserless's full-tier success rate on such pages. No other provider's adapter currently enables ad or consent-banner blocking; they use only their stealth, proxy and CAPTCHA settings. Aligning these settings across providers needs a new full-stealth run, so until then compare full-tier results on pages with consent banners with this difference in mind.
- The Browserless Track 2 harness reaches Browserless's hosted agent through its documented Agent Run API (`POST /agent/run`), which Browserless marks as beta and offers on its Cloud plans, with a normal API key on the public production endpoint and default run settings. Its response shape may change while it is in beta.
- Published Track 1 rankings still use the single-page scenario. Multi-page session rows can be collected with `--scenario multi-page` or `--scenario both`, but they are not mixed into the current public leaderboard.
- Custom Chromium launch-arg support is measured only by the separate `benchmark:custom-launch` probe. Default Speed results do not pass launch flags, and capability-check output is not mixed into published rankings.
- No benchmark replaces testing against your own sites, tasks, account limits, and deployment regions.

## Reproducing a run

Install the pinned Node and npm versions from the repository root, copy `.env.example`, add the provider keys you intend to use, and declare the runner origin:

```bash
nvm install "$(cat .nvmrc)" && nvm use "$(cat .nvmrc)"
npm install --global "$(node -p "require('./package.json').packageManager")"
npm ci
cp .env.example .env
export BENCHMARK_REGION=us-west

npm run benchmark:infrastructure  # Track 1; billable provider calls
npm run benchmark:infrastructure -- --scenario multi-page --stealth none --targets baseline
npm run benchmark:custom-launch   # optional launch-args capability check; billable, not a ranking input
npm run benchmark:agentic         # Track 2; billable provider calls
```

To reproduce a published number, use the same region, input schema versions, and provider configuration recorded in that result's metadata. Benchmark runs execute from the maintainers' copy of this code, which also holds the provider credentials, so a result's `gitSha` identifies a commit in that copy rather than in this repository's history; reproduce a result from the code here with the same recorded configuration. Results from a different network origin should be treated as a new measurement, not a confirmation of identical latency.

Before spending provider credits, read:

- [`README.md`](README.md) for commands, filters, credentials, and output handling
- [`BUDGET.md`](BUDGET.md) for plan assumptions and run-size estimates
- [`../official_results/README.md`](../official_results/README.md) for the citable-results contract

Corrections should be submitted through the repository's [correction issue template](https://github.com/browserless/browser-benchmark/issues/new?template=correction.yml). Methodology changes apply prospectively; already-published snapshots retain the code, inputs, and caveats recorded when they were produced.
