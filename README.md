# Browser Benchmark

Browser Benchmark is an open, reproducible comparison of hosted browser infrastructure and browser-agent
products. It is maintained by [Browserless](https://www.browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=intro) and is designed so that target selection, scoring, pricing
assumptions, raw results, and known limitations can be audited in the same repository.

[View the results](https://cloudbrowserbenchmark.com/?utm_source=github&utm_medium=referral&utm_campaign=browser-benchmark&utm_content=cta-results) · [Methodology](benchmark/METHODOLOGY.md) · [Report a correction](https://github.com/browserless/browser-benchmark/issues/new?template=correction.yml)

Browserless is both the project maintainer and one of the providers measured by Track 1 and Track 2. That is
a conflict of interest. The project addresses it through versioned inputs, provider-neutral scoring,
committed raw results, reproducible commands, and a public correction process. Inclusion is not an
endorsement, and no provider receives a scoring exception.

## Benchmark tracks

- **Track 1 — infrastructure:** connection, navigation, full round-trip latency, concurrency, reliability,
  anti-bot reach, and estimated cost across hosted browser providers.
- **Track 2 — agentic:** independently scored browser tasks executed by each provider's hosted agent product.

Start with the [methodology](benchmark/METHODOLOGY.md), then use the [benchmark operator guide](benchmark/README.md)
for the complete command and environment reference. Canonical published data lives in
[`official_results/`](official_results/).

## Reproduce locally

Node.js 26 is selected by [`.nvmrc`](.nvmrc); `package.json#packageManager` pins npm.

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
