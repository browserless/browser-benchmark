import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fmtCoveredUsd, fmtDurationMs, providerLogoAlt, publishedRunTimestamp } from './format';

describe('fmtDurationMs', () => {
  it('uses milliseconds for short durations', () => {
    assert.equal(fmtDurationMs(1_462), '1,462 ms');
  });

  it('switches to seconds without appending a second unit', () => {
    assert.equal(fmtDurationMs(12_800), '12.8s');
  });
});

describe('publishedRunTimestamp', () => {
  it('prefers a targeted recovery measurement time when the run records one', () => {
    assert.equal(
      publishedRunTimestamp({
        timestamp: '2026-10-20T21:42:08.284Z',
        targetedRecoveryReview: { latestMeasurementAt: '2026-10-21T00:58:33.225Z' },
      }),
      '2026-10-21T00:58:33.225Z',
    );
  });

  it('falls back to the run header timestamp', () => {
    assert.equal(publishedRunTimestamp({ timestamp: '2026-10-20T21:42:08.284Z' }), '2026-10-20T21:42:08.284Z');
  });
});

describe('providerLogoAlt', () => {
  it('names the provider logo', () => {
    assert.equal(providerLogoAlt('browserbase'), 'Browserbase logo');
    assert.equal(providerLogoAlt('anchorbrowser'), 'Anchor Browser logo');
  });
});

describe('fmtCoveredUsd', () => {
  it('shows the amount when cost coverage is complete', () => {
    assert.equal(fmtCoveredUsd(0.01234, 1), '$0.0123');
  });

  it('withholds the amount when cost coverage is incomplete or the amount is unavailable', () => {
    assert.equal(fmtCoveredUsd(0.01234, 0.99), '--');
    assert.equal(fmtCoveredUsd(undefined, 1), '--');
  });
});
