# Cloud Browser Benchmark

Open, reproducible comparison of cloud browser infrastructure and browser-agent products, maintained by [Browserless](https://www.browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=intro). Target selection, scoring, pricing, raw results, and limitations are auditable here.

[View the results](https://cloudbrowserbenchmark.com/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=cta-results) · [Methodology](benchmark/METHODOLOGY.md) · [Report a correction](https://github.com/browserless/browser-benchmark/issues/new?template=correction.yml)

Browserless maintains this project and is measured in Track 1 and Track 2. Versioned inputs, provider-neutral scoring, committed raw results, reproducible commands, and a public correction process address that conflict of interest; inclusion is not an endorsement, and no provider receives a scoring exception.

## Latest published results

October 20, 2026, US West, concurrency 1: 34 baseline and 35 protected targets across 7 antibot vendors. [`official_results/track1-2026-10-us-west.jsonl`](official_results/track1-2026-10-us-west.jsonl).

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

- **Protected-target bypass rate:** mean bypass rate across protected targets at concurrency 1.
- **Baseline median full round trip:** median of per-target median full round-trip times on baseline targets at concurrency 1.
- **Projected cost per 1,000 standard sessions:** median baseline duration-derived cost, each session priced for at least 60 seconds at the published standard browser rate, stealth add-ons excluded; no 1,000-session run was performed.
- Notte is Not benchmarked on protected targets because account or plan errors dominated that scope; the website excludes it from scoring rather than reporting 0%.

Charts, methodology, and outside comparisons: [cloudbrowserbenchmark.com](https://cloudbrowserbenchmark.com/), [About](https://cloudbrowserbenchmark.com/about/), [Other benchmarks](https://cloudbrowserbenchmark.com/other-benchmarks/).

## Benchmark tracks

- **Track 1: infrastructure:** connection, navigation, full round-trip latency, concurrency, reliability, anti-bot reach, and estimated cost across hosted browser providers.
- **Track 2: agentic:** independently scored browser tasks executed by each provider's hosted agent product.

See [benchmark/METHODOLOGY.md](benchmark/METHODOLOGY.md), the [benchmark operator guide](benchmark/README.md), and [`official_results/`](official_results/).

## Reproduce locally

Use Node.js 26 via [`.nvmrc`](.nvmrc).

```bash
nvm install "$(cat .nvmrc)"
nvm use "$(cat .nvmrc)"
npm install --global "$(node -p "require('./package.json').packageManager")"
npm ci
cp .env.example .env
```

Non-billable release gate:

```bash
npm run corpus:check
npm run lint
npm run typecheck
npm test
npm run website:build
```

Benchmark commands call paid external services. See the [cost and safety guide](benchmark/BUDGET.md). Never use production credentials.

```bash
npm run benchmark:infrastructure -- \
  --provider browserless --stealth none --concurrency 1 \
  --target wikipedia-web-browser --n 1
```

## Results and corrections

Published Track 1 results use one canonical JSONL file per month and runner region; see [`official_results/README.md`](official_results/README.md). Report a stale target, incorrect price, scoring problem, missing disclosure, or reproducibility failure with the [Benchmark correction](https://github.com/browserless/browser-benchmark/issues/new?template=correction.yml) issue form, including the result filename and enough evidence to reproduce the claim.

## Contributing and security

- Development and review: [CONTRIBUTING.md](CONTRIBUTING.md)
- Private vulnerability reporting: [SECURITY.md](SECURITY.md)
- Participation: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## Related benchmarks

Part of the Browserless benchmarks:

- [benchmarks](https://github.com/browserless/benchmarks): provider performance benchmarks referenced in our blog posts
- [stealth-bench-v2](https://github.com/browserless/stealth-bench-v2): Browser Use's Stealth Bench V2, rerun against Browserless
- [stealth-browser-fingerprint-benchmark](https://github.com/browserless/stealth-browser-fingerprint-benchmark): the ScrapeOps fingerprint benchmark, rerun against Browserless

## License

Licensed under the [MIT License](LICENSE). Benchmark inputs, raw measurements, third-party names, and logos may also be subject to their original sources' terms and trademark rights; MIT does not grant rights in third-party marks.

---

Maintained by [Browserless](https://www.browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=footer). See our [other repositories](https://github.com/browserless).
