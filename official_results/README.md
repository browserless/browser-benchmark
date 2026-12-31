# Official results

Sanitized benchmark results are versioned here and selected by:

- `manifest.json`: published files, timestamps, source commits and SHA-256 digests.
- `latest.json`: newest published file per track.
- `snapshots/`: immutable target inputs used by the measurements.

Track 1 uses one canonical file per month and runner region. Reviewed reruns
replace the selected rows, including failures and regressions; unaffected rows
and older months remain unchanged. Original artifacts are retained privately,
and consolidated headers preserve their measurement provenance. A composite
header's null source commit/dirty flag does not claim a new clean measurement.

The October 2026 Track 1 files record Node `v24.20.0` in run metadata. Current
development, CI, and local reproduction use Node.js 26.

Result files are validated and passed through the shared redaction step before
they are added here. Corpus snapshots under `snapshots/` are validated for
structure, hashes and per-category quotas; they list public target URLs and are
not redacted. For scoring and interpretation, see the
[methodology](../benchmark/METHODOLOGY.md).

For an individual clean run:

```bash
npm run benchmark:publish -- results/track1-<timestamp>.jsonl
```

The publisher validates and redacts the input, refuses uncertain source
provenance or an existing destination, and updates the manifest/latest pointers.
Monthly consolidation is a separate reviewed step. Track 2 shards must first be
merged with `npm run benchmark:merge-track2 -- shard-results/*.jsonl`.

`other-benchmarks/` holds results from benchmarks other groups publish. Where
the method and data are public, Browserless is rerun with the benchmark's own
method; otherwise only the publisher's results are shown. Each file is one
benchmark, validated at build time by `website/src/lib/other-benchmarks.ts` and
shown on the Other benchmarks page. Every row names who measured it; rows from
the publisher are copied from its published results and were not rerun.
