import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { navSegmentPercent, speedHighlightDetail } from './speed-highlight';

describe('navSegmentPercent', () => {
  it('sizes the navigation segment as nav divided by full round trip', () => {
    assert.equal(navSegmentPercent(641, 1452), (641 / 1452) * 100);
    assert.equal(navSegmentPercent(500, 1000), 50);
  });

  it('returns null when navigation is missing so the bar has no segment', () => {
    assert.equal(navSegmentPercent(null, 1452), null);
    assert.equal(navSegmentPercent(undefined, 1452), null);
  });

  it('clamps a navigation value that exceeds the full round trip', () => {
    assert.equal(navSegmentPercent(2000, 1452), 100);
  });

  it('returns null when the full round trip cannot scale a segment', () => {
    assert.equal(navSegmentPercent(100, 0), null);
    assert.equal(navSegmentPercent(100, Number.NaN), null);
  });

  it('treats a zero navigation time as a present value with no width', () => {
    assert.equal(navSegmentPercent(0, 1452), 0);
  });
});

describe('speedHighlightDetail', () => {
  it('includes both values when navigation is present', () => {
    assert.equal(speedHighlightDetail('1,452 ms', '641 ms'), 'Navigation 641 ms · Full round trip 1,452 ms');
  });

  it('omits navigation when that value is missing', () => {
    assert.equal(speedHighlightDetail('1,452 ms', null), 'Full round trip 1,452 ms');
    assert.doesNotMatch(speedHighlightDetail('1,452 ms', null), /Navigation/);
  });
});
