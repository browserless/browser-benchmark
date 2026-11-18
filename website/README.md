# Browser Benchmark website

The public leaderboard for this repository's browser-infrastructure and browser-agent benchmark. It is a statically exported Next.js application that validates and aggregates committed benchmark results at build time; it does not hardcode leaderboard values.

The public methodology is documented in [`../benchmark/METHODOLOGY.md`](../benchmark/METHODOLOGY.md). The website's About page is the shorter reader-facing summary.

Browserless authors the benchmark and is one of the measured vendors. The site therefore gives no vendor a default highlight, ordering preference, brand color, or badge, and renders coverage caveats consistently.

## Development

Install once at the repository root using the root `package.json` and lockfile. This repository does not use npm workspaces. Run all commands from the repository root:

```bash
npm run website:dev
npm run website:build
npm test
npm run typecheck
npm run lint
```

The build statically exports to `website/out/`. Its prebuild step generates ignored public API artifacts under `website/public/api/`, including the Track 1 summary JSON, Track 2 `agents.json`, CSV table, and raw run copies.

## Results

Root [`official_results/`](../official_results/) is the canonical committed source. Root `results/` is ignored benchmark output and is not a website input until explicitly published. There is no cross-repository synchronization step.

Filesystem access is centralized in `src/lib/loader.ts`. It reads Track 1 and Track 2 files through separate typed parsers, using only files listed in the canonical publication manifest, newest first. Shared Zod schemas validate every selected JSONL row and fail the build on unsupported schema drift. Track 1 pricing comes from `benchmark/pricing.json`; agent summaries come from validated Track 2 harness rows.

## Architecture

```text
src/config.ts                 thresholds and repository URLs
../shared/results-schema.ts   producer/publication/consumer contract
src/lib/loader.ts             result-file loading
src/lib/aggregate.ts          build-time aggregation
src/lib/select.ts             chart selection
src/lib/leaders.ts            generated summaries and FAQ values
src/app/                      pages
src/components/               charts, tables, cards, and sections
scripts/build-public-data.ts  generated public API artifacts
```

Integrity rules and tests ensure missing values are not rendered as zero, configuration failures are excluded from scoring, every figure carries coverage information, unlike cost metrics are not mixed, and isolated/load concurrency conditions remain distinct.

Deployment uses root [`netlify.toml`](../netlify.toml).
