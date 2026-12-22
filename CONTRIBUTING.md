# Contributing

Thank you for helping improve Browser Benchmark.

## Before opening a pull request

- Open or reference an issue for methodology, scoring, target-set, pricing, or persisted-schema changes.
- Do not include credentials, account identifiers, session recordings, private URLs, or raw provider response
  bodies.
- Do not run a paid benchmark merely to validate a code change. Unit tests and deterministic fixtures should
  cover the change whenever possible.
- Preserve provider neutrality: equivalent capabilities should be configured and scored consistently, and
  provider-specific exceptions must be documented.

Install Node.js 26 (`.nvmrc`, `package.json#engines`) and npm 12.0.2 (`packageManager`), then run the
complete non-billable gate. Linux hosts need the `libatomic` runtime (`libatomic1`
on Debian/Ubuntu). The website is a static export; Netlify reads the same version file
at build time, with no deployed Node server or functions.

```bash
npm ci
npm run corpus:check
npm run lint
npm run typecheck
npm test
npm run website:build
```

Pull requests should explain user-visible methodology or result changes, identify newly added dependencies,
and call out any command that can spend money or contact a live provider. A maintainer must separately approve
live validation and publication.

## Benchmark corrections

Use the **Benchmark correction** issue form for disputed results, stale targets, pricing corrections, and
reproduction failures. Include the manifest filename, target or task ID, region, and independently verifiable
evidence. Maintainers will preserve the original snapshot and publish corrections as new evidence rather than
silently replacing historical data.
