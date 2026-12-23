# Cost and execution safety

Both benchmark tracks call paid third-party services. Pricing changes, usage-based proxy traffic, CAPTCHA
solves, retries, and provider-side agent execution can make a run cost more than its reported session price.
Treat every live command and workflow dispatch as a spending action.

## Safe operating rules

1. Use dedicated benchmark accounts and credentials. Never use production or customer credentials.
2. Start with one provider, one task or target, concurrency 1, and one trial or iteration.
3. Confirm the provider dashboard's remaining credits, concurrency ceiling, and overage behavior before a
   multi-provider run.
4. Keep paid schedules disabled unless their protected environment has approved reviewers and a documented
   per-run ceiling.
5. Do not overlap runs that share provider accounts.
6. Review raw failures before publication; authentication, billing, or plan-gating errors are not provider
   performance measurements.

## Track 1

Track 1's default matrix spans providers, target sets, stealth tiers, and concurrency levels. `--n` is the
number of iterations per cell, not the concurrency setting, so total sessions grow linearly with target and
provider count. `--scenario multi-page` uses fewer sessions than the single-page baseline matrix because each
session visits 3 to 5 pages, but each session stays open longer. Concurrency is still 1 or 5. The separate
`benchmark:custom-launch` probe opens at most two short `none` sessions per provider whose adapter exposes
raw launch args, plus no session for providers classified `unsupported`. Protected targets can add
proxy-bandwidth and CAPTCHA charges that some APIs do not report.
The CLI warns about this exposure but does not enforce an account-specific budget. A blocked full-stealth
iteration keeps its session open for the whole 60-second navigation deadline and 120-second content window
before giving up, so a heavily blocked provider can bill up to about three minutes of session time and proxy
traffic per iteration.

### Provider account limits

Some providers stop serving sessions once a plan's credit runs out instead of billing overage. A run that hits
that limit records account errors, not measurements, so check these balances before a full run.

- **Notte:** the Developer plan includes $20 of credit a month, shared by browser time and proxy traffic, and
  refuses new sessions with HTTP 401 "Pro plan limit exceeded" once it is spent. Browser time is negligible
  ($0.01/hour); residential proxy traffic at $10/GB is what uses the credit. In October 2026, proxy use reached
  $19.78 of the $20. That error hit 62 of Notte's 70 full-stealth rows in US West, the only October region
  with full-stealth rows, and all 68 of its baseline rows in US East and EU West, whose `none` sessions then
  still went through Notte's proxy. Every run since September 2026 has hit it. The `none` tier now turns
  Notte's proxy off, so only the `full` tier spends proxy credit. A full-stealth pass on the protected targets
  is about 490 sessions per region. At the bandwidth other providers measure on those targets, that is roughly
  $8 of proxy per region and about $24 across three regions, which is more than the monthly credit. Before a
  multi-region run, top up Notte's credit or move the account to Startup ($100/month), and confirm the
  remaining balance in Notte's console.
- **Steel:** Launch has no monthly fee and comes with $30 of one-time credit that expires after 90 days; after
  that, sessions draw on a funded balance and are refused with "Add funds to continue" when it is empty.
  Proxy and CAPTCHA access on Launch also needs a one-time verification: once $10 of paid credit has been
  added, those features stay on even after it is spent. All three September 2026 runs
  lost Steel rows to an empty balance. Fund the balance before a run.
- **Browser Use Cloud:** usage comes from prepaid credit, and sessions are refused with HTTP 402 once the
  balance reaches $0.00, as happened in a September 2026 run. Its residential proxy costs $5/GB, so the
  `full` tier uses most of the credit. Top up before a multi-region run.
- **Anchor Browser:** plan credit is shared by the $0.01 per-browser creation fee and browser time. A Free-plan
  key ($5 a month) ran out in an early September 2026 run and returned HTTP 402 "Insufficient credits balance"
  for every remaining session. Starter ($50 a month) bills overage at $1 per credit instead of refusing, so
  keep the benchmark key on Starter or above.
- **Driver:** it bills only for bandwidth, at $5/GB, and refuses sessions with HTTP 402 once both the monthly
  allowance and any purchased credit are gone. Start includes $5, about 1 GB, and a single US West baseline
  pass used 995 MB in November 2026, so one region's run can use up the whole allowance. Add credit or move
  to Grow ($49/month) before a multi-region run.

Use explicit selectors for a smoke test:

```bash
npm run benchmark:infrastructure -- \
  --provider browserless --stealth none --concurrency 1 \
  --target wikipedia-web-browser --n 1
```

## Track 2

Track 2 performs a preflight against countable allocations in `pricing.json`. It blocks a projected known
allocation breach unless the operator narrows the run or explicitly accepts overage. Metered dollar spend and
unpublished provider rates remain unquantifiable and require a dashboard check.

```bash
npm run benchmark:agentic -- --harness browserless-agent --task wikipedia-browser-inventor --trials 1
```

## Publication

Analysis is non-billable. Publication must happen only after validating provenance, completeness, redaction,
and provider-account health:

```bash
npm run benchmark:analyze -- results/<run>.jsonl
npm run benchmark:publish -- results/<run>.jsonl
```
