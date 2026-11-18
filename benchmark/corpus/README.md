# Stealth URL corpus

This directory is the versioned source pool for Track 1's rotating stealth benchmark. Discovery, validation,
eligibility decisions, generated review indexes, and immutable releases are deliberately separate. A source saying
that a domain uses an anti-bot product never makes that URL eligible by itself.

## Storage

- `taxonomy.json` defines categories, source aliases, signatures, quotas, domain-concentration limits, and validation TTLs.
- `data/entries.ndjson` contains normalized static target facts and provenance.
- `state/decisions.ndjson` is the append-only eligibility and quarantine ledger.
- `validation/events.ndjson` is the append-only provider-neutral validation log.
- `rejected.ndjson` prevents rejected source candidates from being repeatedly rediscovered.
- `generated/` contains deterministic materialized indexes, coverage, version metadata, and the review queue.
- `versions/<corpus-version>/` contains immutable release inputs.
- `snapshots/YYYY-MM.json` contains immutable monthly samples.
- `data/stealth-urls.{ndjson,csv}` and `validation/2026-09-09.ndjson` are retained as schema-v1 migration inputs.

The corpus version commits to canonical entries, taxonomy, decisions, and validation evidence. Object keys, entries,
decisions, validations, and set-like fields are sorted before hashing. `generatedAt` is derived from the newest input
event rather than the wall clock, so identical inputs produce byte-identical generated artifacts.

## Taxonomy and domain concentration

Vendor/category and blocking mechanism are separate dimensions. Category configuration lives in `taxonomy.json`; the
importer, validator, sampler, and audit commands consume the same file. Adding a category does not require changing
sampler logic.

Canonical URLs are globally unique. Registrable domains are unique per category unless the taxonomy explicitly allows
more. Ticketmaster is a compatibility category for one site's custom defense, so it permits five distinct public URLs
on `ticketmaster.com`. Coverage reports always expose this one-domain concentration; it must not be interpreted as five
independent defenses.

When a source reports multiple products, the configured `classificationPriority` selects the specific bot manager
ahead of a generic CDN/WAF classification. All source evidence remains in the entry for audit.

## Import and rebuild

Download the exact artifact recorded in `sources.json`. The importer verifies its SHA-256 before reading it:

```bash
npm run corpus:import -- --crawlora /path/to/top1m.jsonl.gz
npm run corpus:build
npm run corpus:check
```

Imports are deterministic and resumable. They normalize URLs, remove fragments and known tracking parameters, reject
credentials/non-HTTP URLs, apply conservative unsafe-content exclusions, preserve stable IDs, consult the rejection
ledger, and write atomically. Re-importing the same source is a no-op.

`corpus:build -- --release` additionally writes the immutable hash-addressed version directory. Use `--release` only
for reviewed release candidates rather than every local rebuild.

## Validation and review

The provider-neutral validator performs a bounded public HTTP request. It follows no more than five redirects, rejects
private/local destinations on every hop, reads at most 256 KiB, stores no cookie values, submits no forms, and solves
no challenges. A 202 response (AWS WAF's JavaScript challenge) is recorded as blocked, like 401, 403, and 429:

```bash
npm run corpus:validate -- --status candidate --concurrency 8
npm run corpus:validate -- --category kasada --limit 10
npm run corpus:validate -- --due
npm run corpus:validate -- --snapshot benchmark/corpus/snapshots/2026-10.json
npm run corpus:apply-validation
npm run corpus:build
```

`apply-validation` quarantines dead pages, cross-domain redirect drift, authentication changes, stale assertions, and
classification drift with machine-readable reasons. A missing assertion only counts as stale when the response was the
page itself (reachable or redirected); a challenge or error body cannot prove the content changed. Category drift
only counts when the response is another vendor's challenge (blocked); an unchallenged page usually shows only the CDN
in front of the site. Transient errors remain candidates for another bounded pass.
Automatic policy decisions are append-only and can be superseded without deleting history.

`generated/review-queue.ndjson` separates candidates with a plausible content assertion from those needing research.
`corpus:promote-ready` promotes only entries where the same bounded observation contains a stable non-challenge title
or heading, independently observes the expected category, and detects neither authentication nor a paywall. Other
entries require manual review or a separately budgeted browser-validation campaign.

The reviewed browser batches are recorded idempotently with the `corpus:apply-browser-review*` scripts. Their
eligibility decisions link the earlier provider-neutral category observation and the later rendered-content browser
observation as separate target-specific evidence. A signed anti-bot block may prove the category, but it cannot prove
real content; promotion still requires a separate reachable or redirected browser observation with a stable assertion.
This preserves what each validator actually observed instead of copying provider evidence into the browser event.

Manual lifecycle commands are explicit and attributable:

```bash
npm run corpus:manage -- add --input entry.json --actor reviewer@example.com
npm run corpus:manage -- update --id target-id --assertion "Stable page heading" --actor reviewer@example.com
npm run corpus:manage -- quarantine --id target-id --reason stale-assertion --actor reviewer@example.com
npm run corpus:manage -- restore --id target-id --validation validation-id --actor reviewer@example.com
```

An eligible target requires a real-content assertion, expected-category evidence, linked validation evidence, and no
authentication or paywall signal. A decision may combine multiple validation events for the same target, such as a
passive category observation and a browser-rendered content observation. HTTP 200 alone never proves eligibility.

## Audit and monthly sampling

```bash
npm run corpus:audit
npm run corpus:preflight -- --month 2026-11
```

`corpus:preflight` is the recommended way to create a month's snapshot. It samples, validates every sampled target with
the provider-neutral validator, quarantines failures under the same policy as `apply-validation`, and resamples until
every target in the sample has passed a fresh check. Then it rebuilds the generated artifacts and writes the immutable
snapshot. Commit the snapshot together with the new validation events and decisions. Timeouts, network errors, and
unexpected statuses other than 404 and 410 are not quarantined. Timeouts, network errors, and 5xx responses get one more
request; any target that stays inconclusive is listed as `inconclusive` in the output for a reviewer to look at before
committing. `--fail-on-inconclusive` instead fails without writing anything, for runs with no reviewer. The preflight
refuses a month that already has a snapshot, and fails closed when quarantines leave a category below quota.

Validating changes the corpus version, so the preflight fixes the seed from the month and the corpus version it started
from (or `--seed`), and records that seed in the snapshot. A failing target therefore only frees its own slot instead
of reshuffling the whole sample. `corpus:sample -- --month 2026-10 --per-category 5` still samples without validation.

The strict audit fails unless at least 1,000 targets are eligible, every active category meets its configured minimum,
all eligibility decisions link to evidence that proves both classification and real content, validations are within
the configured TTL, URLs are canonical, domain concentration is allowed by taxonomy, and generated artifacts are current.

The monthly seed is derived from the month and corpus version. Each snapshot takes exactly five targets from every
active category by default, keeping month-to-month category weights comparable instead of randomly varying the sample
size. Snapshots include their own content hash, corpus version, taxonomy hash, category counts, validation IDs, and
complete sampled target facts. The sampler avoids targets used in the prior six snapshots where possible, prefers
distinct domains, and fails closed when any active category has fewer targets than the configured quota.

Track 1 accepts a snapshot with `--snapshot <path>`. The scheduled workflow loads a committed snapshot or creates one
with `corpus:preflight` on its US West runner, once, uploads it as an artifact, and gives those exact bytes to every
regional job and retry. Published runs retain both the full snapshot under `official_results/snapshots/` and its hash,
seed, corpus version, category counts, and target IDs in run metadata. Production verification resolves the complete
active-category set from the current taxonomy or a hash-matched taxonomy in `versions/`, so missing or unexpected
categories fail before provider calls. Use the workflow's `snapshot_path` input to replay a previously published
snapshot exactly; retain its hash-matched taxonomy release if the live taxonomy later changes.

## Responsible use and ownership

Only public pages are candidates. Respect site terms and `robots.txt`, keep rates low, never log in or submit forms,
never include credentials or customer-private URLs, and do not bypass CAPTCHAs, paywalls, or safety interstitials.
Store short assertions and hashes rather than captured page bodies. Source classifications are point-in-time evidence,
not guarantees about a site's current defenses.

Eligibility decisions retain their existing actor and validation provenance. Publishing a derived monthly snapshot
does not require a separate reviewer-identity field. A second reviewer should approve changes to taxonomy,
unsafe-content policy, or automated eligibility rules.
