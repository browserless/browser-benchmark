# Changelog

Methodology, task-set, scoring, schema, pricing, and publication changes are recorded here. Git history is the
source for ordinary implementation changes that do not affect how results are produced or interpreted.

## Unreleased

- Track 1: added an opt-in custom launch arguments capability check (`npm run benchmark:custom-launch`). It
  tests `--window-size=1366,768` and `--force-device-scale-factor=2` on providers whose adapters expose a raw
  Chromium launch-args parameter, verifies the flags in-page, and classifies each provider as
  `verified_supported`, `accepted_not_applied`, `restricted`, or `unsupported`. Default Speed runs, published
  snapshots, and website rankings are unchanged.
- Track 1: added an optional multi-page session scenario. `--scenario multi-page` opens one baseline session and visits 3 to 5 pages in order at the existing concurrency levels 1 and 5. The default remains the historical single-page matrix. Multi-page rows record per-page and session-level timings, including amortized round trip, and the website continues to rank only single-page rows so published snapshots stay comparable.
- Corpus validation: a fetched page is decoded with the charset it declares (the `Content-Type` header, then a
  `<meta>` tag) and no longer always as UTF-8, and a title or heading that contains U+FFFD is not taken as a content
  assertion. Pages in other encodings, such as Shift_JIS, had produced assertions made of replacement characters,
  which no rendered page can match, so every provider is blocked on them: `crawlora-f8cc23b40898f230` (in the
  2026-11 snapshot) and `crawlora-f44e9ba1f0ebe8d2`. Both entries keep that assertion until they are validated again.
- Documentation and site copy: Track 2 scope, protected-target counts, Node version, and the published run date
  now match the harness, October snapshot, run metadata, and current Node requirement.
- Track 1 baseline targets: `loc-gov-home` is removed, and four heavy pages are replaced with lighter ones:
  `nasa-history` with `nasa-about`, `gnu-bash-manual` with `gnu-bash-home`, `wikipedia-renewable-energy` with
  `wikipedia-solar-panel`, and `wikipedia-machine-learning` with `wikipedia-gradient-descent`. Baseline latency and
  bandwidth from before this change are not directly comparable with later runs.
- Pricing: `pricing.json` re-verified against every provider's pricing page on 2026-12-10. Browserbase now bills
  browser time per millisecond and proxy bandwidth per byte, with no per-session minimum, so its sessions are no
  longer priced as at least one minute and one MB; every Browserbase run is priced at the new billing. Kernel no
  longer says it never charges for proxies: Hobbyist includes 5 GB and Start-Up 20 GB, with no published rate past
  that, so its proxy stays priced at $0. Kernel's free plan is now named Free, Notte bills LLM tokens with a plan
  markup (Track 1 uses none), and Anchor Browser's two pricing pages disagree on Team concurrency (50 or 30).
  Browser Use Cloud's entry records that CAPTCHA solving is included at no extra charge and that its `none` tier
  turns the solver off. Every other rate is unchanged. Because published results are repriced against the current
  `pricing.json` at build time, Browserbase's costs drop on every published run's page, and its US West cost per
  1,000 protected sessions falls from $21.67 to $15.34; each JSONL file keeps its as-run cost.
- Track 1: the Browserless bandwidth listener no longer attaches Puppeteer to the live session. It now opens a bare
  CDP connection that enables only the `Network` domain on the page and sums `Network.loadingFinished` bytes as
  before. Puppeteer's page setup was visible to bot defenses: with it attached, solved challenges on some targets
  never released the page, so earlier Browserless full-stealth rows can understate its success rate.
- Track 1: the shared CDP path no longer emulates an 800x600 viewport and no longer opens a fresh tab. Pages keep
  each provider's own window size and the session's first tab, as the providers' connection guides recommend;
  several providers document the emulated viewport and blank tab as detectable. Every CDP provider's results can
  shift, so rows before this change are not directly comparable with later ones.
- Track 1: `none` is now a real no-stealth baseline for Notte and Browserbase. Both solve CAPTCHAs by default, and
  Notte also routes through its residential proxy by default, so their `none` rows had stealth features on. Notte's
  `none` now sets `proxies: false` and `solve_captchas: false`; Browserbase's sets `solveCaptchas: false`.
- Track 1: Kernel's full tier uses `captcha_solver` and `proxy: { mode: 'default' }` in place of the deprecated
  `stealth: true`, which Kernel's SDK documents as the same setting. Its stealth proxy is an ISP pool.
- Track 1: Browser Use Cloud sessions use its current v4 API. The request and defaults are unchanged from v2.
- Track 1: Browser Use Cloud's `none` tier now turns CAPTCHA solving off, which Browser Use enables by default, so
  its `none` rows had a solver on. It sends Browser Use's browser-level CDP command
  `BrowserUse.setCaptchaSolverEnabled` with `enabled: false` after creating the session, because the create-time
  `solveCaptchas: false` is rejected for some US projects. The full tier keeps the default solver. The switch's time
  is left out of session start-up and round-trip timings, since other providers set the same option in their create
  request. If the switch fails, the session is stopped and the iteration counts as a failure, not a `none` row.
- Track 2: three providers now get a total cost per task, from their own billing, so the agents page's cost columns
  fill in. Browser Use Cloud reports each session's total (model, browser time and proxy). Firecrawl reports the
  credits each agent job used, priced at its Hobby plan's $0.0038 per credit; its agent is in preview, and the five
  free runs a day report 0 credits. Browserless bills its hosted agent for browser time only, so its session cost is
  its total; that cost now adds one 30-second unit for browser startup and teardown, which Browserless bills
  beyond the agent's own run time, so earlier Browserless rows understate it by one unit. The run's own `units` field comes
  from model tokens and isn't billed. Anchor Browser, Browserbase and Notte report no per-run charge: they get a
  browser-time estimate at their published rates, and their totals stay blank, because Anchor's AI-step fee,
  Browserbase's plan-bundled agent runs and Notte's model tokens aren't reported per run.
- Track 2: `warfarin-aspirin-interaction` now accepts "bleed" as well as "bleeding" (task set `schema_version` 19).
  Answers are matched as whole words, so an answer using Drugs.com's own wording, that the combination may make
  patients "bleed more easily", was scored as wrong. The fact checked and the
  300-character answer limit are unchanged. Results from earlier months were scored under the stricter rule.
- Track 2: the Browserless and Firecrawl adapters now wait and retry a request their provider refuses with HTTP 429,
  up to five times, honoring `Retry-After` (capped at 30 seconds) or backing off from 2 seconds. A 429 means the
  provider did nothing with the request, so creating, polling and cancelling a run are all safe to retry.
  Rate-limited requests had been failing tasks before any agent ran. Time spent waiting counts toward the task's
  five-minute deadline and its measured execution time, but not toward Browserless's session cost, which starts when
  Browserless accepts the run.
- Pricing: `pricing.json` re-verified against every provider's pricing page on 2026-11-18. Browser Use Cloud's
  browser rate rose from $0.02 to $0.06 per hour, still billed by the minute with a one-minute minimum. Steel now
  bills browser time per second, rounded up to the next whole second, instead of per minute with a one-minute
  minimum, so its short Track 1 sessions cost far less than before; its pricing page moved to
  `steel.dev/docs/platform/pricing`. Firecrawl's concurrency fell to 25, 50 and 100 on Standard, Growth and Scale,
  and its Agent is now in preview with five free daily runs and unpublished per-call pricing. Every other rate is
  unchanged. Because published results are repriced against the current `pricing.json` at build time, earlier
  months' Browser Use and Steel costs change on the website too; each JSONL file keeps its as-run cost.
- Track 2: every harness now asks its agent for a short final answer of one sentence or less, appended to the
  task instruction in the same words for every provider. The judge already rejected answers over 300 characters
  so a pasted page could not pass on an incidental match, but agents were never told, so a correct answer could
  fail on length alone. Scoring is unchanged. Results from earlier
  months were produced without this request, so providers whose agents answer at length may score higher from
  this release on for that reason alone.
- Track 1: Notte now rejects CDP viewport emulation (`Emulation.setDeviceMetricsOverride`), which failed every
  Notte session before navigation from November 2026. Notte sessions now request the 800x600 viewport at
  session creation (`viewport_width`/`viewport_height`), and the runner skips its emulation for them. Pages
  keep the 800x600 size puppeteer-core emulates for every other provider, whose behavior is unchanged.
- Track 2: fixed four adapters that were out of date with their providers' current APIs. Browserless's hosted agent is now driven through its documented Agent Run API (`POST /agent/run`, then
  polling `GET /agent/run/{id}`) with the same prompt and default settings, replacing the undocumented CLI
  WebSocket protocol whose final message no longer carried the answer; a `succeeded` run goes to the judge, and
  `failed`, `stopped` and `timed_out` runs are recorded as errors or timeouts. Browser Use Cloud runs that
  finish (`stopped` or `idle`) now go to the judge instead of being failed on the agent's own success flag,
  the same rule as every other harness. Browserbase reads the answer and step count from its new default result
  object (`summary`, `stepsTaken`) rather than recording the whole object as the answer. Firecrawl keeps polling
  the job ID returned at creation, because status responses no longer repeat it, and records the job's `error`
  on failure. The judge, tasks and scoring are unchanged.
- Website: errors caused by the benchmark's own provider accounts running out of credit or hitting a plan
  limit ("Insufficient credits balance", "Account is out of credits", "You need at least $0.01 in credits",
  "Pro plan limit exceeded") are now classified as account errors (not benchmarked, excluded from scoring)
  instead of infrastructure failures. This affects only the September 2026 runs shown in run history: 102
  Anchor Browser, 168 Notte, 61 Steel and 9 Browser Use Cloud rows no longer count against those providers'
  reliability. October results are unchanged.
- Track 1: added Driver (driver.dev) as a ninth provider. Driver runs real Chrome on its own hardware with ISP
  egress and has no stealth-off setting, so `none` is its plain `hosted` browser and `full` adds its
  `hosted_stealth` policy and CAPTCHA solver; the adapter never requests its people's-devices session type.
  Driver bills bandwidth only ($5/GB on both tiers, no browser-time charge), priced from measured bytes. It
  places sessions by country rather than region: the US runners request US sessions and the EU West runner
  requests Netherlands sessions (`DRIVER_COUNTRY`). On its first
  US West baseline Driver billed 995 MB for 680 sessions, within about 1% of the runner's per-session measurement.
- Results: the October 2026 US West release adds Driver's standard-tier baseline (68 cells, 680 sessions) and
  full-stealth tier (70 cells, 700 sessions) against the same 34 baseline targets and 35-target October
  snapshot. They were measured on 2026-11-04, about three weeks after the other providers, from a US West
  (SFO3) origin. Every other row is unchanged. The release header keeps its October timestamp, because the
  website groups releases by that month; Driver's run times are recorded in its `measurementSources` entries.
- Results: the October 2026 US East and EU West releases add Driver's standard-tier baseline (68 cells each,
  34 targets, same October snapshot), measured on 2026-11-04 from NYC3 and AMS3 droplets with country `us` and
  `nl`. Every other row is unchanged. From the Netherlands, Driver's network failed every session to nasa.gov,
  usa.gov and loc.gov (`net::ERR_SOCKS_CONNECTION_FAILED`) and every concurrency-5 session to the IETF RFC 2616
  page, which the other providers load from EU West; these are published as measured.
- Pricing: `pricing.json` browser-session pricing re-verified against every provider's pricing page on 2026-11-02
  (Track 2 agent-run allocations keep their own `last_verified` dates). Notte's browser-session
  rate fell from $0.05 to $0.01 per hour. Browser Use Cloud dropped subscriptions for pay-as-you-go, with
  concurrency unlocked by cumulative top-ups. Anchor Browser added a Team plan ($500/month, 50 concurrent).
  Steel's stealth browser is now Enterprise-only. Every other rate is unchanged.
- Track 1: Kernel browsers now launch headless (the SDK defaulted to headful, which Kernel bills 8x higher:
  $0.06/hour against $0.48/hour). Every run is priced at the headless rate, including October 2026,
  whose Kernel sessions ran headful and billed $0.48/hour. A live check confirmed headless standard and
  full-stealth sessions reach their targets.
- Pricing: Kernel is now priced at its headful rate ($0.48/hour) instead of headless ($0.06/hour). The Track 1
  adapter never sets `headless`, and Kernel's SDK defaults it to false, so every Kernel cost was 8x too low.
  `pricing.json` records the browser type in `browser_type`.
- Pricing: Notte sessions are priced in whole minutes with a one-minute minimum, inferred from the benchmark
  account's October 2026 usage ($0.000169 per session, one minute at $0.01/hour). Notte doesn't publish its
  rounding; per-second pricing understated its sessions about 30x.
- Pricing: session cost now follows each provider's billing granularity: 30-second units (Browserless),
  whole minutes with a one-minute minimum (Browserbase, Steel, Anchor Browser, Browser Use Cloud), Anchor
  Browser's $0.01 per-session creation fee (not in the per-hour list price), Browserbase's one-MB proxy minimum, and proxyless egress where
  billed. Raw seconds understated short sessions by up to ~30x. Anchor Browser's $8/GB proxy is now read
  from `pricing.json`, so its full-stealth rows are priced instead of null.
- Track 1: Browserless full-stealth now measures proxy bandwidth. The adapter opens a CDP connection to the
  same BrowserQL session via `reconnect()` and counts `Network.loadingFinished` bytes like every other
  provider, so its full-stealth rows are priced instead of null. Listener setup and teardown are excluded
  from `fullRoundTripMs`.
- Website: a full-stealth row with no measured proxy bandwidth is priced from the median bandwidth the other
  providers measured on the same target in the same run, and every display marks the cost `est.`. This gives
  Browserless a stealth projection for the October 2026 results, which predate its bandwidth measurement.
- Website: the spend projector no longer adds a plan's fee on top of the usage that fee already pays for. Each
  total is the cheapest published plan for the chosen concurrency and volume: its monthly fee, plus usage beyond
  the plan's included allowance at the plan's overage rate. Free tiers with no published overage are hard caps.
  For example, 10k standard Browserless sessions now project to $35 (Prototyping, inside its 20k units)
  instead of $47.50.
- Pricing: Browserless is priced on annual billing throughout ($25/$140/$350 per month, 10/40/100 concurrent).
  `pricing.json` previously paired its monthly fees with its annual concurrency and annual unit rate, a
  combination Browserless doesn't sell. No other provider publishes annual plans, so the others stay monthly.
- Website: Browser Use's concurrency tiers unlock only after a total has been paid to date ($100 for 50, $1,000
  for 250, $5,000 for 500, $25,000 for 1,000; prepaid credits). The projector now counts that prepayment
  spread over 12 months whenever a year of usage wouldn't cover it, instead of treating the tier as free.
- Website: Browserbase's included browser hours and proxy GB now each cover only their own usage in the
  spend projector, instead of one pooled allowance.
- Website: the spend projector prices each session's browser time for at least 60 seconds, rounded the way each
  provider bills, so projections reflect real workloads rather than the benchmark's single page loads (about
  2-8 s). The per-1,000-session charts (standard and stealth) use the same 60-second minimum. Proxy and CAPTCHA
  add-ons stay as measured. The footer says so, and the monthly sessions and concurrency inputs explain
  themselves in an info icon.
- Website: published Track 1 rows are repriced against the current `pricing.json` at build time, so displayed
  costs and the spend projector reflect current prices without a rerun. Legacy plans no longer offered are
  hidden from the projector.
- Track 1: every provider's full-stealth iteration now gets a 60-second navigation deadline and a 120-second
  content window (previously 30 and 30); `none` stays at 30 and 30. Browserless's full-stealth path uses the
  same deadlines instead of its own: a navigation timeout is a failure rather than something to recover from,
  and challenge solving fits inside the content window instead of adding up to 75 seconds of its own.
  `navigationMs` no longer includes Browserless's solve time. Recorded as `browserlessRecoveryPolicy` version 4.
- Track 1: a full-stealth row whose proxy bytes weren't measured, or whose assumed plan has no per-GB proxy
  rate, now reports `cost: null` instead of pricing that bandwidth at zero. This affects Browserless's
  BrowserQL path and, until its rate is read from `pricing.json`, Anchor Browser.
- Track 1: every provider now gets the same rate-limit retry, applied by the runner to session creation,
  connect and teardown: up to six retries from 5 seconds, doubling, capped at 5 minutes per wait. This
  replaces per-adapter handling that ranged from tuned retries (Notte, Steel, Anchor Browser) and SDK
  defaults (Browserbase, Kernel) to none (Hyperbrowser, Browser Use Cloud, Browserless). SDK auto-retries and
  Steel's request pacing are removed. Retry waits count toward `sessionReadyMs`.
- Track 1: a new month's stealth targets are validated live before the run. When no snapshot is committed for
  the month, the scheduled run samples with `corpus:preflight` on its US West runner: every sampled URL gets a
  fresh HTTP check, failures are quarantined, and the freed slots are resampled until all targets pass. The
  seed is fixed from the corpus version the preflight started from, and the snapshot records it. A missing
  content assertion now only counts as stale on a real page response, a vendor change only counts on another
  vendor's challenge, and AWS WAF's 202 challenge is recorded as blocked. Three browser-reviewed AWS WAF
  targets (setlist.fm, howstuffworks.com, legislation.govt.nz) join the pool.
- Track 1: the stealth-corpus validator (`provider-neutral-http-v3`) records which vendors served their own
  challenge or block page, whatever the status code. A PerimeterX `/blocked` page served with a 200 is now
  recorded as blocked by PerimeterX instead of quarantining the target as a stale assertion. A vendor change
  now needs another vendor's challenge page, not just a CDN header or cookie on an edge 403. Validations
  recorded before this change keep the rule they were judged by.
- Already-published results keep the code and caveats they were produced with.
