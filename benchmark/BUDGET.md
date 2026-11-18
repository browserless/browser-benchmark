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
provider count. Protected targets can add proxy-bandwidth and CAPTCHA charges that some APIs do not report.
The CLI warns about this exposure but does not enforce an account-specific budget. A blocked full-stealth
iteration keeps its session open for the whole 60-second navigation deadline and 120-second content window
before giving up, so a heavily blocked provider can bill up to about three minutes of session time and proxy
traffic per iteration.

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
