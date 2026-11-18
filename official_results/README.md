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
