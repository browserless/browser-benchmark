import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fmtDurationMs } from './format';
import {
  speedHighlightDetail,
  speedHighlightParts,
  speedSegmentAriaLabel,
  speedSegmentTooltip,
  speedSegmentWidths,
  teardownFromMedians,
} from './speed-highlight';

describe('teardownFromMedians', () => {
  it('is the remainder of the full round trip after startup and navigation', () => {
    assert.equal(teardownFromMedians(1452, 554, 641), 257);
  });

  it('floors a negative remainder at 0', () => {
    assert.equal(teardownFromMedians(1000, 600, 500), 0);
  });

  it('returns null when startup or navigation is missing', () => {
    assert.equal(teardownFromMedians(1452, null, 641), null);
    assert.equal(teardownFromMedians(1452, 554, null), null);
  });
});

describe('speedSegmentWidths', () => {
  it('scales the three parts so they fill the bar when the medians do not sum to the total', () => {
    const parts = speedHighlightParts(1000, 400, 400);
    const widths = speedSegmentWidths(parts);
    assert.equal(parts.teardownMs, 200);
    assert.equal(widths.startupPct + widths.navPct + widths.teardownPct, 100);
    assert.equal(widths.startupPct, 40);
    assert.equal(widths.navPct, 40);
    assert.equal(widths.teardownPct, 20);
  });

  it('scales startup and navigation when they exceed the full round trip', () => {
    const widths = speedSegmentWidths(speedHighlightParts(1000, 600, 500));
    assert.equal(widths.teardownPct, 0);
    assert.equal(widths.startupPct, (600 / 1100) * 100);
    assert.equal(widths.navPct, (500 / 1100) * 100);
    assert.equal(widths.startupPct + widths.navPct + widths.teardownPct, 100);
  });

  it('clamps negative inputs to 0 before scaling', () => {
    const parts = speedHighlightParts(1000, -20, 250);
    assert.equal(parts.startupMs, 0);
    const widths = speedSegmentWidths(parts);
    assert.equal(widths.startupPct, 0);
    assert.equal(widths.navPct, 25);
    assert.equal(widths.teardownPct, 75);
  });

  it('falls back to known parts and an unlabeled remainder when a part is missing', () => {
    const missingNav = speedSegmentWidths(speedHighlightParts(1000, 250, null));
    assert.equal(missingNav.startupPct, 25);
    assert.equal(missingNav.navPct, 0);
    assert.equal(missingNav.teardownPct, 0);
    assert.equal(missingNav.restPct, 75);

    const missingBoth = speedSegmentWidths(speedHighlightParts(1000, null, null));
    assert.equal(missingBoth.restPct, 100);
    assert.equal(missingBoth.startupPct, 0);
  });
});

describe('speedSegmentTooltip', () => {
  it('names only the hovered segment', () => {
    assert.equal(speedSegmentTooltip('startup', 554, fmtDurationMs), 'Startup 554 ms');
    assert.equal(speedSegmentTooltip('navigation', 641, fmtDurationMs), 'Navigation 641 ms');
    assert.equal(speedSegmentTooltip('teardown', 257, fmtDurationMs), 'Teardown 257 ms');
  });

  it('includes the provider in the segment accessible name', () => {
    assert.equal(speedSegmentAriaLabel('Browserless', 'startup', 554, fmtDurationMs), 'Browserless startup 554 ms');
    assert.equal(
      speedSegmentAriaLabel('Browserless', 'navigation', 641, fmtDurationMs),
      'Browserless navigation 641 ms',
    );
    assert.equal(speedSegmentAriaLabel('Browserless', 'teardown', 257, fmtDurationMs), 'Browserless teardown 257 ms');
  });
});

describe('speedHighlightDetail', () => {
  it('includes startup, navigation, teardown, and the full round trip', () => {
    const parts = speedHighlightParts(1452, 554, 641);
    assert.equal(
      speedHighlightDetail(parts, fmtDurationMs),
      'Startup 554 ms · Navigation 641 ms · Teardown 257 ms · Full round trip 1,452 ms',
    );
  });

  it('omits missing parts and teardown when it is not meaningful', () => {
    assert.equal(
      speedHighlightDetail(speedHighlightParts(1452, 554, null), fmtDurationMs),
      'Startup 554 ms · Full round trip 1,452 ms',
    );
    assert.equal(
      speedHighlightDetail(speedHighlightParts(1452, null, null), fmtDurationMs),
      'Full round trip 1,452 ms',
    );
  });
});
