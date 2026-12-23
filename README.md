# Cloud Browser Benchmark

Cloud Browser Benchmark is an open, reproducible comparison of cloud browser infrastructure and browser-agent
products. It is maintained by [Browserless](https://www.browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=intro) and is designed so that target selection, scoring, pricing
assumptions, raw results, and known limitations can be audited in the same repository.

[View the results](https://cloudbrowserbenchmark.com/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=cta-results) · [Methodology](benchmark/METHODOLOGY.md) · [Report a correction](https://github.com/browserless/browser-benchmark/issues/new?template=correction.yml)

Browserless is both the project maintainer and one of the providers measured by Track 1 and Track 2. That is
a conflict of interest. The project addresses it through versioned inputs, provider-neutral scoring,
committed raw results, reproducible commands, and a public correction process. Inclusion is not an
endorsement, and no provider receives a scoring exception.

## Latest published results

These headline figures are computed from the canonical Track 1 release
[`official_results/track1-2026-10-us-west.jsonl`](official_results/track1-2026-10-us-west.jsonl), the default
view on [cloudbrowserbenchmark.com](https://cloudbrowserbenchmark.com/). Run date: October 20, 2026
(`2026-10-20T21:42:08.284Z`). Runner region: US West (`us-west`). Headline metrics use concurrency 1
(isolated). The run covers 34 baseline targets and 35 protected targets. The protected set covers 7 antibot
vendors, with 5 targets each: Akamai, AWS WAF, Cloudflare, DataDome, Kasada, PerimeterX/HUMAN, and
Ticketmaster. Those 35 protected targets are the October monthly snapshot, sampled from the corpus at 5
targets per category. The curated `benchmark/tasks/protected-targets.json` file currently lists 39 pages and
is used when a run omits `--snapshot`. Regional measurements are published separately and are not averaged.
The October run metadata records Node `v24.20.0`. Current repository development, CI, and local reproduction
use Node.js 26.

| Provider                                                                     | Protected-target bypass rate | Baseline median full round trip | Projected cost per 1,000 standard sessions |
| ---------------------------------------------------------------------------- | ---------------------------- | ------------------------------- | ------------------------------------------ |
| [Anchor Browser](https://cloudbrowserbenchmark.com/providers/anchorbrowser/) | 81.0%                        | 4,266 ms                        | $10.94                                     |
| [Browserbase](https://cloudbrowserbenchmark.com/providers/browserbase/)      | 78.1%                        | 1,604 ms                        | $1.67                                      |
| [Browserless](https://cloudbrowserbenchmark.com/providers/browserless/)      | 93.7%                        | 1,452 ms                        | $1.40                                      |
| [Browser Use](https://cloudbrowserbenchmark.com/providers/browserusecloud/)  | 87.9%                        | 2,722 ms                        | $1.15                                      |
| [Driver](https://cloudbrowserbenchmark.com/providers/driver/)                | 75.9%                        | 7,276 ms                        | $2.81                                      |
| [Hyperbrowser](https://cloudbrowserbenchmark.com/providers/hyperbrowser/)    | 73.7%                        | 1,615 ms                        | $1.67                                      |
| [Kernel](https://cloudbrowserbenchmark.com/providers/kernel/)                | 81.9%                        | 2,136 ms                        | $1.00                                      |
| [Notte](https://cloudbrowserbenchmark.com/providers/notte/)                  | Not benchmarked              | 1,705 ms                        | $0.17                                      |
| [Steel](https://cloudbrowserbenchmark.com/providers/steel/)                  | 75.9%                        | 3,521 ms                        | $1.33                                      |

Protected-target bypass rate is the mean bypass rate across protected targets at concurrency 1. Baseline
median full round trip is the median of per-target median full round-trip times on baseline targets at
concurrency 1. Projected cost per 1,000 standard sessions is the median across baseline targets of the
duration-derived cost, with each session priced for at least 60 seconds at the provider's published standard
browser rate and stealth add-ons excluded. No 1,000-session run was performed. Notte's protected-target
bypass is marked Not benchmarked because account or plan errors dominated that scope, so the website excludes
it from scoring rather than reporting 0%.

Interactive charts, methodology, and outside comparisons are on
[cloudbrowserbenchmark.com](https://cloudbrowserbenchmark.com/),
[About](https://cloudbrowserbenchmark.com/about/), and
[Other benchmarks](https://cloudbrowserbenchmark.com/other-benchmarks/).

## Benchmark tracks

- **Track 1: infrastructure:** connection, navigation, full round-trip latency, concurrency, reliability,
  anti-bot reach, and estimated cost across hosted browser providers.
- **Track 2: agentic:** independently scored browser tasks executed by each provider's hosted agent product.

Start with the [methodology](benchmark/METHODOLOGY.md), then use the [benchmark operator guide](benchmark/README.md)
for the complete command and environment reference. Canonical published data lives in
[`official_results/`](official_results/).

## Reproduce locally

Node.js 26 is selected by [`.nvmrc`](.nvmrc) and required by `package.json#engines`; `package.json#packageManager` pins npm. The published October 2026 results recorded Node `v24.20.0` at run time.

```bash
nvm install "$(cat .nvmrc)"
nvm use "$(cat .nvmrc)"
npm install --global "$(node -p "require('./package.json').packageManager")"
npm ci
cp .env.example .env
```

The non-billable release gate is:

```bash
npm run corpus:check
npm run lint
npm run typecheck
npm test
npm run website:build
```

Benchmark commands call paid external services. Review the [cost and safety guide](benchmark/BUDGET.md), add
only the credentials for providers you intend to test, declare the runner region, and start with a narrowly
scoped smoke command from the operator guide. Never use production or customer credentials.

```bash
npm run benchmark:infrastructure -- \
  --provider browserless --stealth none --concurrency 1 \
  --target wikipedia-web-browser --n 1
```

The default Track 1 run still opens one session per page and does not pass Chromium launch flags.
`--scenario multi-page` measures 3 to 5 baseline pages inside one session at the same concurrency levels.
`npm run benchmark:custom-launch` is a separate, opt-in capability check for raw launch-arg support. Neither
optional path changes published Speed rankings. See [`benchmark/METHODOLOGY.md`](benchmark/METHODOLOGY.md).

## Results and corrections

Published Track 1 results use one canonical JSONL file per month and runner region, selected by
`official_results/manifest.json`. Reviewed reruns replace matching older rows in that month's file;
original artifacts remain in private backups and source provenance is retained in the consolidated header.
Older months are not overwritten. Regional measurements are displayed separately rather than averaged.
See [`official_results/README.md`](official_results/README.md) for the replacement policy.

Use the repository's **Benchmark correction** issue form to report a stale target, incorrect price, scoring
problem, missing disclosure, or reproducibility failure. Please include the result filename and enough
evidence for another person to reproduce the claim.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and review requirements, [SECURITY.md](SECURITY.md) for
private vulnerability reporting, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for participation expectations.

## Related benchmarks

Part of the Browserless benchmarks:

- [benchmarks](https://github.com/browserless/benchmarks): provider performance benchmarks referenced in our blog posts
- [stealth-bench-v2](https://github.com/browserless/stealth-bench-v2): Browser Use's Stealth Bench V2, rerun against Browserless
- [stealth-browser-fingerprint-benchmark](https://github.com/browserless/stealth-browser-fingerprint-benchmark): the ScrapeOps fingerprint benchmark, rerun against Browserless

## License

Source code is available under the [MIT License](LICENSE). Benchmark inputs, raw measurements, third-party
names, and logos may also be subject to their original sources' terms and trademark rights; the MIT license
does not grant rights in third-party marks.

---

Maintained by [Browserless](https://www.browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=footer). See our [other repositories](https://github.com/browserless).
