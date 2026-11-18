// Tests progress.ts. createProgress()/createMultiProgress()'s *TTY* branch isn't exercised directly (this
// test run's stderr isn't a real TTY, and faking process.stderr.fd's TTY-ness isn't worth it) — but that
// same fact means every test() below runs through their *non-TTY* fallback for free, which is real,
// observable (console.error) behavior worth pinning down, not just the pure rendering helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StringDecoder } from 'node:string_decoder';
import {
  capPartialLine,
  createCollapsingLog,
  createMultiProgress,
  createProgress,
  decodeWriteChunk,
  fitToWidth,
  formatDuration,
  moveDown,
  moveUp,
  formatDeferredOutput,
  renderProgressLine,
  takeCompleteLines,
} from '../progress.js';

test('formatDuration: seconds, minutes, and hours are each formatted plainly', () => {
  assert.equal(formatDuration(9), '9s');
  assert.equal(formatDuration(65), '1m05s');
  assert.equal(formatDuration(3725), '1h02m');
});

test('formatDuration: a non-finite duration renders as unknown rather than NaN/Infinity', () => {
  assert.equal(formatDuration(NaN), '?');
  assert.equal(formatDuration(Infinity), '?');
});

test('renderProgressLine: 0 done shows no eta yet, not a bogus 0s', () => {
  const line = renderProgressLine(0, 10, 0, 'browserless target=x');
  assert.match(line, /0\/10 \(0%\) eta \?/);
});

test('renderProgressLine: rounds down to 99% until the unit actually completes', () => {
  // 235/236 rounds to 100% under plain Math.round — the display must not claim done before it is.
  const line = renderProgressLine(235, 236, 800_000, 'notte target=y');
  assert.match(line, /\(99%\)/);
  assert.match(line, /eta /);
});

test('renderProgressLine: reads 100% and "done" only once done === total', () => {
  const line = renderProgressLine(236, 236, 800_000, 'notte target=y');
  assert.match(line, /\(100%\)/);
  assert.match(line, /done/);
});

test('renderProgressLine: total 0 renders as fully done rather than dividing by zero', () => {
  const line = renderProgressLine(0, 0, 0, 'nothing selected');
  assert.match(line, /\(100%\)/);
});

test('renderProgressLine: includes the label verbatim', () => {
  const line = renderProgressLine(3, 10, 5_000, 'hyperbrowser stealth=full target=amazon-product — batch 2/2');
  assert.ok(line.endsWith('hyperbrowser stealth=full target=amazon-product — batch 2/2'));
});

test('moveUp/moveDown: a count of 0 emits nothing, not "\\x1b[0A" — the ANSI spec treats a 0 param as 1, not "stay put"', () => {
  assert.equal(moveUp(0), '');
  assert.equal(moveDown(0), '');
});

test('moveUp/moveDown: a positive count emits the matching CSI cursor-move sequence', () => {
  assert.equal(moveUp(1), '\x1b[1A');
  assert.equal(moveUp(8), '\x1b[8A');
  assert.equal(moveDown(3), '\x1b[3B');
});

test('fitToWidth: a line no wider than the terminal is returned unchanged', () => {
  assert.equal(fitToWidth('short line', 80), 'short line');
});

test('fitToWidth: a line wider than the terminal is truncated with a marker, not left to wrap', () => {
  const line = 'x'.repeat(100);
  const fit = fitToWidth(line, 40);
  assert.equal(fit.length, 40);
  assert.ok(fit.endsWith('…'));
});

test('fitToWidth: a non-positive width is treated as "no limit" rather than truncating to nothing', () => {
  assert.equal(fitToWidth('anything', 0), 'anything');
  assert.equal(fitToWidth('anything', -5), 'anything');
});

test('fitToWidth: width 1 returns a single character, not a lone marker plus overflow', () => {
  assert.equal(fitToWidth('hello', 1), 'h');
});

// createProgress()/createMultiProgress() fall back to a plain, non-TTY implementation whenever
// process.stderr isn't a real TTY — true in this test run, so these exercise the real fallback code path,
// not a mock of it.
test('createProgress (non-TTY fallback): update() alone prints nothing — every iteration would flood a log', (t) => {
  const spy = t.mock.method(console, 'error', () => {});
  const progress = createProgress(3);
  progress.update('browserless target=x');
  assert.equal(spy.mock.callCount(), 0);
});

test('createProgress (non-TTY fallback): complete() prints one line per unit, carrying the last label', (t) => {
  const spy = t.mock.method(console, 'error', () => {});
  const progress = createProgress(3);
  progress.update('browserless target=x');
  progress.complete();
  progress.update('browserless target=y');
  progress.complete();
  assert.equal(spy.mock.callCount(), 2);
  assert.match(String(spy.mock.calls[0].arguments[0]), /\[1\/3\].*target=x/);
  assert.match(String(spy.mock.calls[1].arguments[0]), /\[2\/3\].*target=y/);
});

test('createProgress (non-TTY fallback): total 0 stays fully silent, even across update()/complete()', (t) => {
  const spy = t.mock.method(console, 'error', () => {});
  const progress = createProgress(0);
  progress.update('anything');
  progress.complete();
  assert.equal(spy.mock.callCount(), 0);
});

test('createProgress (non-TTY fallback): log() still forwards to console.error', (t) => {
  const spy = t.mock.method(console, 'error', () => {});
  const progress = createProgress(3);
  progress.log('SKIP: browserless — missing required env var(s): BROWSERLESS_API_KEY');
  assert.equal(spy.mock.callCount(), 1);
  assert.match(String(spy.mock.calls[0].arguments[0]), /SKIP: browserless/);
});

test('createMultiProgress (non-TTY fallback): each row completes and reports independently, prefixed by key', (t) => {
  const spy = t.mock.method(console, 'error', () => {});
  const multi = createMultiProgress([
    { key: 'browserless', total: 2, label: 'browserless' },
    { key: 'notte', total: 5, label: 'notte' },
  ]);
  multi.forKey('browserless').update('stealth=full target=a');
  multi.forKey('browserless').complete();
  multi.forKey('notte').update('stealth=none target=b');
  multi.forKey('notte').complete();

  assert.equal(spy.mock.callCount(), 2);
  assert.match(String(spy.mock.calls[0].arguments[0]), /^\[browserless\] 1\/2.*target=a/);
  assert.match(String(spy.mock.calls[1].arguments[0]), /^\[notte\] 1\/5.*target=b/);
});

test('createMultiProgress (non-TTY fallback): an unknown key is a defensive no-op, not a throw', () => {
  const multi = createMultiProgress([{ key: 'browserless', total: 2, label: 'browserless' }]);
  const handle = multi.forKey('not-a-real-provider');
  assert.doesNotThrow(() => {
    handle.update('x');
    handle.complete();
    handle.finish();
  });
});

// takeCompleteLines backs the stream gate that keeps foreign output (a provider's console.error, an SDK
// warning) from desyncing the bar block's cursor math — a partial line printed early would leave the cursor
// mid-line and the block would be painted onto the end of it.
test('takeCompleteLines: whole lines are released, a trailing partial line is held back', () => {
  const { lines, rest } = takeCompleteLines('first\nsecond\npartial');
  assert.equal(lines, 'first\nsecond\n');
  assert.equal(rest, 'partial');
});

test('takeCompleteLines: a buffer with no newline yet releases nothing', () => {
  const { lines, rest } = takeCompleteLines('no newline yet');
  assert.equal(lines, '');
  assert.equal(rest, 'no newline yet');
});

test('takeCompleteLines: a buffer ending in a newline releases all of it and holds nothing', () => {
  const { lines, rest } = takeCompleteLines('done\n');
  assert.equal(lines, 'done\n');
  assert.equal(rest, '');
});

test('createCollapsingLog: nothing is printed live — the bars are the only thing on screen mid-run', (t) => {
  const spy = t.mock.method(console, 'error', () => {});
  const log = createCollapsingLog('browserless');
  log.note('no iteration reached content', 'SKIP: cell 1');
  log.note('no iteration reached content', 'SKIP: cell 2');
  assert.equal(spy.mock.callCount(), 0);
});

test('createCollapsingLog: summary reports one entry per kind, with a count and the first example', () => {
  const log = createCollapsingLog('browserless');
  for (let i = 1; i <= 4; i++) log.note('no iteration reached content', `SKIP: cell ${i} — 500`);
  log.note('concurrency above plan ceiling', 'SKIP: concurrency=10');

  assert.deepEqual(log.summary(), [
    'browserless: 4 cells skipped — no iteration reached content',
    '  first: SKIP: cell 1 — 500',
    'browserless: 1 cell skipped — concurrency above plan ceiling',
    '  first: SKIP: concurrency=10',
  ]);
});

test('createCollapsingLog: a log nothing was noted on summarises to nothing', () => {
  assert.deepEqual(createCollapsingLog('notte').summary(), []);
});

// takeCompleteLines backs the stream gate that keeps foreign output (a provider's console.error, an SDK
// warning) from desyncing the bar block's cursor math — a partial line printed early would leave the cursor
// mid-line and the block would be painted onto the end of it.
test('takeCompleteLines: whole lines are released, a trailing partial line is held back', () => {
  const { lines, rest } = takeCompleteLines('first\nsecond\npartial');
  assert.equal(lines, 'first\nsecond\n');
  assert.equal(rest, 'partial');
});

test('takeCompleteLines: a buffer with no newline yet releases nothing', () => {
  const { lines, rest } = takeCompleteLines('no newline yet');
  assert.equal(lines, '');
  assert.equal(rest, 'no newline yet');
});

test('takeCompleteLines: a buffer ending in a newline releases all of it and holds nothing', () => {
  const { lines, rest } = takeCompleteLines('done\n');
  assert.equal(lines, 'done\n');
  assert.equal(rest, '');
});

// formatDeferredOutput renders what the stream gate collected while the bars were up — a provider's own
// console.error, a vendor SDK's warnings — after the block comes down.
test('formatDeferredOutput: repeats collapse to one counted line, ordered by frequency', () => {
  const counts = new Map([
    ['steel: failed to attach CDP network listener: Target closed', 3],
    ['browserless: failed to tear down session: socket hang up', 37],
  ]);
  const lines = formatDeferredOutput(counts, 0);
  assert.match(lines[0], /2 distinct line\(s\), 40 total/);
  assert.equal(lines[1], '  x37 browserless: failed to tear down session: socket hang up');
  assert.equal(lines[2], '  x3 steel: failed to attach CDP network listener: Target closed');
});

test('formatDeferredOutput: a line seen once carries no count prefix', () => {
  const lines = formatDeferredOutput(new Map([['notte: teardown exceeded 30000ms', 1]]), 0);
  assert.equal(lines[1], '  notte: teardown exceeded 30000ms');
});

test('formatDeferredOutput: occurrences past the distinct-line cap are counted, not called distinct', () => {
  const lines = formatDeferredOutput(new Map([['kernel: boom', 2]]), 5);
  assert.match(lines[0], /7 total/); // the 2 retained plus the 5 whose text wasn't kept
  // "occurrence(s)", not "distinct line(s)": once a line's text is dropped, a repeat of it can't be told
  // apart from a new line, so the count can only be honest about occurrences.
  assert.match(lines[lines.length - 1], /5 further line occurrence\(s\) past the 200-distinct-line cap/);
});

test('formatDeferredOutput: nothing collected renders nothing at all, not an empty header', () => {
  assert.deepEqual(formatDeferredOutput(new Map(), 0), []);
});

// capPartialLine bounds the fragment the stream gate holds while waiting for a newline — a foreign writer
// that never sends one (another library's own \r-updated progress line) would otherwise grow it all run.
test('capPartialLine: a fragment under the cap is held unchanged, still waiting for its newline', () => {
  assert.equal(capPartialLine('half a line', 64), 'half a line');
});

test('capPartialLine: a fragment past the cap is released as a marked, newline-terminated line', () => {
  const capped = capPartialLine('x'.repeat(100), 64);
  assert.ok(capped.startsWith('x'.repeat(64)));
  assert.ok(capped.endsWith('\n'));
  assert.match(capped, /truncated: 64 chars with no newline/);
});

// The cap is applied to what's left *after* complete lines are extracted. Capping the combined buffer instead
// would skip a fragment trailing a newline — "message\n" plus 100KB of newline-free output — which is the
// unbounded-growth case the cap exists for.
test('capPartialLine: the fragment trailing a newline is still capped, since it is capped on its own', () => {
  const { rest } = takeCompleteLines(`message\n${'x'.repeat(100)}`);
  const capped = capPartialLine(rest, 64);
  assert.ok(capped.endsWith('\n'));
  assert.match(capped, /truncated: 64 chars with no newline/);
});

// decodeWriteChunk mirrors Writable.write()'s own chunk handling, so the stream gate reads the same text the
// terminal would have received.
test('decodeWriteChunk: a Uint8Array decodes as UTF-8 bytes, not as its comma-joined element list', () => {
  // String(new Uint8Array([0xc3, 0xa9, 0x0a])) is "195,169,10" — the newline the gate keys off would vanish.
  const decoded = decodeWriteChunk(new StringDecoder('utf8'), new Uint8Array([0xc3, 0xa9, 0x0a]));
  assert.equal(decoded, 'é\n');
});

test('decodeWriteChunk: a byte chunk ignores the declared encoding, exactly as Writable.write() does', () => {
  // write(buffer, 'hex') writes the raw bytes; decoding them as hex would give "c3a90a" and lose the newline.
  const decoded = decodeWriteChunk(new StringDecoder('utf8'), Buffer.from('é\n'), 'hex');
  assert.equal(decoded, 'é\n');
});

test('decodeWriteChunk: a multi-byte character split across two writes survives the split', () => {
  const decoder = new StringDecoder('utf8');
  assert.equal(decodeWriteChunk(decoder, Buffer.from([0xc3])), '');
  assert.equal(decodeWriteChunk(decoder, Buffer.from([0xa9, 0x0a])), 'é\n');
});

test('decodeWriteChunk: a string chunk passes through unchanged', () => {
  assert.equal(
    decodeWriteChunk(new StringDecoder('utf8'), 'browserless: socket hang up\n'),
    'browserless: socket hang up\n',
  );
});

test('decodeWriteChunk: a string chunk with a byte encoding is decoded from those bytes, as Node would', () => {
  assert.equal(decodeWriteChunk(new StringDecoder('utf8'), 'c3a90a', 'hex'), 'é\n');
});

test('decodeWriteChunk: text written while the decoder holds a partial character stays in write order', () => {
  // A lead byte arrives alone, then a plain string. Routed through the decoder, the orphaned byte resolves to
  // U+FFFD *ahead* of the string, matching the byte order it was written in. Returning the string directly
  // instead — the short-circuit this replaced — would emit "plain" first and then attach the held byte to
  // whatever byte write came next, printing text on a line it was never written to.
  const decoder = new StringDecoder('utf8');
  assert.equal(decodeWriteChunk(decoder, Buffer.from([0xc3])), '');
  assert.equal(decodeWriteChunk(decoder, 'plain\n'), '\ufffdplain\n');
});

test('decodeWriteChunk: a valid character split across two byte writes still reassembles', () => {
  const decoder = new StringDecoder('utf8');
  assert.equal(decodeWriteChunk(decoder, Buffer.from([0xc3])), '');
  assert.equal(decodeWriteChunk(decoder, Buffer.from([0xa9, 0x0a])), 'é\n');
});
