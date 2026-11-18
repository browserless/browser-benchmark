import type { Track1Metadata, Track1Row } from './results-schema.js';

export function track1MetadataFixture(overrides: Partial<Track1Metadata> = {}): Track1Metadata {
  return {
    type: 'run_metadata',
    track: 'track1',
    timestamp: '2026-10-01T00:00:00.000Z',
    gitSha: 'fixture-sha',
    gitDirty: false,
    nodeVersion: 'v24.20.0',
    region: 'us-west',
    targetSetSchemaVersions: { baseline: 2, protected: 4 },
    targetSetOverride: null,
    pricingSchemaVersion: 2,
    pricingLastUpdated: '2026-10-01',
    sampleSize: 1,
    ...overrides,
  };
}

export function track1RowFixture(overrides: Partial<Track1Row> = {}): Track1Row {
  return {
    provider: 'example',
    stealthTier: 'none',
    region: 'us-west',
    targetSet: 'baseline',
    target: 'example-target',
    url: 'https://example.com/',
    concurrency: 1,
    firstBatch: {
      isIsolatedColdStart: true,
      iterations: [
        {
          sessionReadyMs: 100,
          navigationMs: 200,
          fullRoundTripMs: 350,
          failed: false,
          blocked: false,
          errorMessage: null,
        },
      ],
    },
    sessionReady: null,
    navigation: null,
    fullRoundTrip: null,
    navigationModel: 'client',
    failureRate: 0,
    blockedRate: 0,
    bypassRate: 1,
    sampleSize: 1,
    browserVersion: 'Chrome/fixture',
    allFailed: false,
    sampleErrorMessage: null,
    cost: null,
    proxyGbMeasured: false,
    captchaSolvesMeasured: false,
    ...overrides,
  };
}
