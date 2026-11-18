// Console progress bar for the CLI entry points. A cell/trial can take many seconds (session creation,
// navigation, a full stealth solve), and the loop was otherwise silent until it printed a row — no way to
// tell a slow cell from a hung one. Renders only when stderr is a real TTY: a redirected/piped run (CI logs,
// `> out.log`) gets a plain per-unit status line instead of the \r/ANSI bar, since that would corrupt a log
// file and a bare no-op would leave CI runs just as silent as before. The result rows themselves are
// unaffected either way — those go to stdout, this only ever writes to stderr.
import { isatty } from 'node:tty';
import { StringDecoder } from 'node:string_decoder';

const BAR_WIDTH = 24;

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) return '?';
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m${rem.toString().padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h${(m % 60).toString().padStart(2, '0')}m`;
}

// Exported for testing; done/total describe completed units only — the in-flight one isn't counted done
// until it actually finishes, so the bar never claims credit for work that hasn't landed yet.
export function renderProgressLine(done: number, total: number, elapsedMs: number, label: string): string {
  const pct = total > 0 ? Math.min(1, done / total) : 1;
  const filled = Math.round(pct * BAR_WIDTH);
  const bar = '#'.repeat(filled) + '-'.repeat(BAR_WIDTH - filled);
  const etaS = done > 0 && done < total ? (elapsedMs / 1000 / done) * (total - done) : NaN;
  const eta = done < total ? `eta ${formatDuration(etaS)}` : 'done';
  // Capped below 100 until done actually reaches total — rounding 235/236 up to "100%" while still
  // reporting an eta would claim a completion that hasn't happened yet.
  const displayPct = done < total ? Math.min(99, Math.round(pct * 100)) : 100;
  return `[${bar}] ${done}/${total} (${displayPct}%) ${eta} — ${label}`;
}

// Exported for testing. A rendered line longer than the terminal is wide wraps onto a second physical
// line — harmless for createProgress's single \r-redrawn line, but fatal for createMultiProgress's cursor
// math, which moves by a fixed count of physical lines per row and would then land on the wrong row for
// every row below the wrapped one. Track 1's labels carry stealth/target/concurrency/iteration text and
// can run well past common 80-column widths, so this is a real, not theoretical, wrap risk.
export function fitToWidth(line: string, width: number): string {
  if (width <= 0 || line.length <= width) return line;
  if (width === 1) return line.slice(0, 1);
  return `${line.slice(0, width - 1)}…`;
}

// process.stderr.columns is live (reflects a resize since the last read) but can be undefined for a TTY
// that hasn't reported a size yet; 80 matches the common fallback terminal width.
function terminalWidth(): number {
  return process.stderr.columns ?? 80;
}

// Exported for testing. A foreign write can arrive as a partial line (no trailing newline yet) — printing
// it immediately would leave the cursor mid-line, and the block would then be painted onto the end of it.
// Hold the tail until its newline shows up.
export function takeCompleteLines(buffer: string): { lines: string; rest: string } {
  const cut = buffer.lastIndexOf('\n');
  if (cut === -1) return { lines: '', rest: buffer };
  return { lines: buffer.slice(0, cut + 1), rest: buffer.slice(cut + 1) };
}

type StreamWrite = typeof process.stderr.write;

// Beyond this many *distinct* deferred lines, further lines are counted but their text isn't retained — a bug
// that stamps a session id into every message would otherwise grow this map for the whole run. The counter for
// those is occurrences, not distinct identities: once a line's text is dropped, a repeat of it is
// indistinguishable from a brand-new line, so it can only be reported as an occurrence count.
const DEFERRED_LINE_CAP = 200;

// A foreign writer that never emits a newline (another library's own \r-updated progress line, a single
// enormous JSON blob) would otherwise grow the held partial line for the entire run. At the cap the fragment
// is released as a line of its own so the buffer can't accumulate unboundedly.
const PARTIAL_LINE_CAP = 64 * 1024;

// Exported for testing. Takes the fragment left over after complete lines have been extracted — so it is
// always newline-free — and returns it unchanged while it's still plausibly a partial line. Past the cap it
// comes back terminated (and marked), which is the caller's signal to release it as a line of its own instead
// of holding it.
export function capPartialLine(fragment: string, cap = PARTIAL_LINE_CAP): string {
  if (fragment.length <= cap) return fragment;
  return `${fragment.slice(0, cap)} ... [truncated: ${cap} chars with no newline]\n`;
}

// Exported for testing. Ordered by frequency, since the interesting line on a failing run is the one that
// fired 140 times, and it's the one a plain chronological dump buries.
export function formatDeferredOutput(counts: Map<string, number>, unretained: number): string[] {
  if (counts.size === 0 && unretained === 0) return [];
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const total = [...counts.values()].reduce((sum, c) => sum + c, 0) + unretained;
  const lines = [
    `Output from the run, held back so it wouldn't interleave with the bars ` +
      `(${entries.length} distinct line(s), ${total} total):`,
  ];
  for (const [line, count] of entries) lines.push(`  ${count > 1 ? `x${count} ` : ''}${line}`);
  if (unretained > 0)
    lines.push(
      `  ... ${unretained} further line occurrence(s) past the ${DEFERRED_LINE_CAP}-distinct-line cap, ` +
        `text not retained`,
    );
  return lines;
}

// Exported for testing. Mirrors what Writable.write() itself does with a chunk, so the gate sees the same
// text the terminal would have:
//   - a Buffer or any TypedArray/DataView is written as raw bytes and `encoding` is ignored entirely, so it
//     always decodes as UTF-8. Honouring a declared 'hex' here would render "é\n" as "c3a90a" and lose the
//     newline the gate keys off. (String(chunk) on a Uint8Array is worse still: "195,169,10".)
//   - a string chunk is text, unless the caller declared a byte encoding for it ('hex', 'base64', 'latin1'),
//     which is what Node decodes to bytes before writing.
// Everything is routed through the one decoder, including plain UTF-8 strings that need no decoding: the
// decoder holds the bytes of a multi-byte character split across two writes until its continuation arrives,
// so a string returned around those held bytes would come out ahead of text written before it.
export function decodeWriteChunk(decoder: StringDecoder, chunk: unknown, encoding?: unknown): string {
  if (Buffer.isBuffer(chunk)) return decoder.write(chunk);
  if (ArrayBuffer.isView(chunk)) return decoder.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
  const text = typeof chunk === 'string' ? chunk : String(chunk);
  const enc = typeof encoding === 'string' ? encoding.toLowerCase() : undefined;
  const declared = typeof chunk === 'string' && enc && enc !== 'utf8' && enc !== 'utf-8' && Buffer.isEncoding(enc);
  return decoder.write(Buffer.from(text, declared ? (enc as BufferEncoding) : 'utf8'));
}

// Output written by code that doesn't know a bar is on screen — a provider's own console.error
// (providers/runner.ts's CDP/teardown warnings, providers/browserless.ts's BAP close warning), a vendor SDK's
// logging, Node's own deprecation notices — scrolls the terminal out from under the bar's cursor math: "home"
// stops being the line below the last row, so the next erase clears the wrong lines and leaves a stale copy of
// the whole block behind. That is what makes a redrawing bar look like it's appending. Rather than chase every
// call site, intercept the streams for as long as a bar is live.
//
// stderr's foreign writes are collected, not printed: on a run where sessions are failing these are
// near-duplicates (the same teardown error once per session), so live they're both a screen of noise and a
// full block repaint apiece. They're collapsed by exact message and reported once the bars come down. Anything
// that *does* know about the bar (Progress.log) bypasses the gate and prints live — see log().
//
// stdout is different: it's only gated when it's a TTY too (a redirected `> results.jsonl` can't disturb the
// block), and it's passed through immediately rather than collected, because a result row is the run's actual
// output — deferring it would reorder it out of the stream a caller may be reading.
//
// Returns a release function: restores the streams, then prints the collected summary.
function installStreamGate(erase: () => void, repaint: () => void, writeOut: StreamWrite): () => void {
  const streams = [process.stderr, process.stdout].filter((s) => isatty(s.fd));
  const originals = new Map<NodeJS.WriteStream, StreamWrite>();
  const pending = new Map<NodeJS.WriteStream, string>();
  const counts = new Map<string, number>();
  // Occurrences past DEFERRED_LINE_CAP, not distinct lines — see the cap's comment.
  let unretained = 0;
  let flushed = false;

  function collect(text: string) {
    for (const line of text.split('\n')) {
      if (!line) continue; // the trailing empty field after the final newline, and any blank spacer lines
      const seen = counts.get(line);
      if (seen !== undefined) counts.set(line, seen + 1);
      else if (counts.size < DEFERRED_LINE_CAP) counts.set(line, 1);
      else unretained += 1;
    }
  }

  // Node accepts a string, a Buffer, or any TypedArray/DataView as a write chunk. The decoder is per stream
  // because it carries state across writes (see decodeWriteChunk).
  const decoders = new Map<NodeJS.WriteStream, StringDecoder>();
  function decoderFor(stream: NodeJS.WriteStream): StringDecoder {
    let decoder = decoders.get(stream);
    if (!decoder) {
      decoder = new StringDecoder('utf8');
      decoders.set(stream, decoder);
    }
    return decoder;
  }

  for (const stream of streams) {
    const original = stream.write.bind(stream) as StreamWrite;
    const deferred = stream === process.stderr;
    originals.set(stream, original);
    stream.write = ((chunk: unknown, encoding?: unknown, callback?: unknown) => {
      const cb = typeof encoding === 'function' ? encoding : callback;
      // Partial lines are held until their newline arrives: collected, a fragment would count as its own
      // distinct message; printed, it would leave the cursor mid-line with the block painted onto the end of it.
      // Complete lines first, then cap what's left: capping the combined buffer would skip a fragment that
      // happens to trail a newline ("message\n" + 100KB with no newline), which is exactly the unbounded case.
      const { lines, rest } = takeCompleteLines(
        (pending.get(stream) ?? '') + decodeWriteChunk(decoderFor(stream), chunk, encoding),
      );
      const capped = capPartialLine(rest);
      // capPartialLine only ever adds a trailing newline, so that's what marks the fragment as released.
      const releasedFragment = capped.endsWith('\n');
      pending.set(stream, releasedFragment ? '' : capped);
      const released = releasedFragment ? lines + capped : lines;
      if (released) {
        if (deferred) {
          collect(released);
        } else {
          erase();
          original(released);
          repaint();
        }
      }
      if (typeof cb === 'function') (cb as (err?: Error | null) => void)();
      // TTY writes are synchronous on POSIX, so there's no backpressure to report on.
      return true;
    }) as StreamWrite;
  }

  function release() {
    if (flushed) return;
    flushed = true;
    for (const [stream, original] of originals) {
      stream.write = original;
      // decoder.end() releases any trailing bytes of a multi-byte character that never got its continuation.
      const rest = (pending.get(stream) ?? '') + (decoders.get(stream)?.end() ?? '');
      if (rest) (stream === process.stderr ? collect : original)(rest);
    }
    for (const line of formatDeferredOutput(counts, unretained)) writeOut(`${line}\n`);
  }

  // A run that dies before finish() — an uncaught throw, or a caller's own error handler writing to the
  // still-gated stderr — would otherwise take every collected line down with it. ('exit' does not fire on a
  // Ctrl-C, so an interrupted run still loses them; the rows themselves are on disk regardless.)
  process.once('exit', release);

  return release;
}

export interface Progress {
  /** Redraws the bar with a label for what's currently running, without changing the completed count. */
  update(label: string): void;
  /** Marks one more unit done (advances the count feeding % and ETA) and redraws with the last label. */
  complete(): void;
  /**
   * Prints an ordinary status line live, above the bar, which is cleared and redrawn beneath it. Unlike a
   * plain console.error — which the stream gate collects for an end-of-run summary (see installStreamGate) —
   * a line logged through here is one the caller chose to surface while the run is still going.
   */
  log(message: string): void;
  /** Clears the bar for good — call once that unit's work is finished. */
  finish(): void;
}

const NOOP_PROGRESS: Progress = {
  update() {},
  complete() {},
  log(message) {
    console.error(message);
  },
  finish() {},
};

// Non-TTY fallback with real total/done to report against — a bare no-op here would mean a piped/CI run
// gets no per-unit visibility at all, exactly the silence this whole module exists to fix. update() stays
// silent regardless (an iteration can fire many times per unit; printing every one would flood a log far
// worse than the silence it replaces), but complete() prints one plain line per finished unit, carrying
// whatever label was last set so the line still says what just finished.
function createPlainProgress(total: number): Progress {
  let done = 0;
  let label = '';
  return {
    update(nextLabel: string) {
      label = nextLabel;
    },
    complete() {
      done += 1;
      console.error(`[${done}/${total}] ${label}`);
    },
    log(message: string) {
      console.error(message);
    },
    finish() {},
  };
}

// total === 0 (an empty selection after --provider/--target filtering) would divide by zero into a
// meaningless bar; the no-op keeps that case silent rather than printing "0/0 (NaN%)" or a stream of
// "[0/0]" lines.
export function createProgress(total: number): Progress {
  if (total === 0) return NOOP_PROGRESS;
  if (!isatty(process.stderr.fd)) return createPlainProgress(total);

  const start = Date.now();
  // Bound before installStreamGate() patches the stream: the bar's own writes have to bypass the gate, or
  // every redraw would recurse straight back into it.
  const writeOut = process.stderr.write.bind(process.stderr);
  let done = 0;
  let label = '';
  let lastLine = '';

  function draw() {
    lastLine = fitToWidth(renderProgressLine(done, total, Date.now() - start, label), terminalWidth());
    writeOut(`\r\x1b[K${lastLine}`);
  }

  function erase() {
    writeOut('\r\x1b[K');
  }

  function repaint() {
    if (lastLine) writeOut(`\r\x1b[K${lastLine}`);
  }

  const release = installStreamGate(erase, repaint, writeOut);

  return {
    update(nextLabel: string) {
      label = nextLabel;
      draw();
    },
    complete() {
      done += 1;
      // Redraws with the same label that was already showing — complete() reports a count change, not
      // a new activity, so there's nothing else to relabel it with. (Previously this passed the whole
      // rendered line — bar, %, eta and all — back in as the "label," so every completion nested the
      // prior frame inside the next one.)
      draw();
    },
    log(message: string) {
      // Written straight through writeOut, bypassing the stream gate: a caller that asked for this line
      // knows a bar is on screen, so it prints live rather than being collected for the end.
      erase();
      writeOut(`${message}\n`);
      repaint();
    },
    finish() {
      erase();
      release();
    },
  };
}

// A caller that logs once per unit of work drowns the bars it's reporting against: run-infrastructure's
// per-cell SKIP paths (a dead key, an exhausted account, a concurrency ceiling) fire on every cell, and each
// line clears and repaints the whole block. Nothing is printed live — the bar row's own label is where a run
// in trouble shows up while it's still running (see runProvider's failed-cell suffix) — so this collapses
// repeats by kind, keeps the first message of each as the example, and reports one entry per kind after the
// bars come down. Nothing is lost: every row is in the JSONL regardless.
export interface CollapsingLog {
  /** Counts one occurrence of `kind`, keeping `message` as the example if it's the first. */
  note(kind: string, message: string): void;
  /** One entry per kind seen — print these after MultiProgress.finish(). */
  summary(): string[];
}

export function createCollapsingLog(name: string): CollapsingLog {
  const kinds = new Map<string, { count: number; first: string }>();
  return {
    note(kind: string, message: string) {
      const seen = kinds.get(kind);
      if (seen) seen.count += 1;
      else kinds.set(kind, { count: 1, first: message });
    },
    summary(): string[] {
      const lines: string[] = [];
      for (const [kind, { count, first }] of kinds) {
        lines.push(`${name}: ${count} ${count === 1 ? 'cell' : 'cells'} skipped — ${kind}`);
        lines.push(`  first: ${first}`);
      }
      return lines;
    },
  };
}

export interface ProgressRow {
  /** Stable identity for this row (e.g. a provider or harness name) — not shown, just used to address it. */
  key: string;
  /** This row's unit of work is separate from every other row's; each gets its own done/total/ETA. */
  total: number;
  /** Shown before the first update() call. */
  label: string;
}

export interface MultiProgress {
  /** Look up the Progress handle for one row — pass this into whatever runs that unit of work concurrently. */
  forKey(key: string): Progress;
  /** Clears the whole block for good — call once every row's work is finished. */
  finish(): void;
}

const NOOP_MULTI_PROGRESS: MultiProgress = {
  forKey: () => NOOP_PROGRESS,
  finish() {},
};

// Non-TTY fallback, one plain line per completed unit per row (see createPlainProgress) — prefixed with
// the row's own key, since without the bar's fixed screen position that's the only way to tell rows apart
// once their lines are interleaved in a scrolling log.
function createPlainMultiProgress(rows: ProgressRow[]): MultiProgress {
  const state = new Map(rows.map((r) => [r.key, { done: 0, total: r.total, label: r.label }]));
  return {
    forKey(key: string): Progress {
      const s = state.get(key);
      if (!s) return NOOP_PROGRESS;
      return {
        update(label: string) {
          s.label = label;
        },
        complete() {
          s.done += 1;
          console.error(`[${key}] ${s.done}/${s.total} ${s.label}`);
        },
        log(message: string) {
          console.error(message);
        },
        finish() {},
      };
    },
    finish() {},
  };
}

// A bare CSI count of 0 isn't a no-op — the ANSI spec defaults an omitted-or-zero Pn to 1 — so a real n-1/up
// value of 0 (a single-row block, or redrawing the top row) must skip the sequence entirely rather than emit
// "\x1b[0A", which would move the cursor one line too far. Exported for testing; every dynamic cursor move
// in createMultiProgress goes through these two, so this is the one place that bug can be caught.
export function moveUp(k: number): string {
  return k > 0 ? `\x1b[${k}A` : '';
}
export function moveDown(k: number): string {
  return k > 0 ? `\x1b[${k}B` : '';
}

// One line per row, all visible at once, each independently updated in place — for work that genuinely runs
// concurrently (providers, harnesses): a single shared bar can only ever show one of them as "current",
// which starts flickering unpredictably between contributors once more than one is really in flight at a
// time. Renders only on a real TTY, matching createProgress(); falls back to createPlainMultiProgress()
// otherwise (a piped/CI run still gets one line per completed unit, prefixed by row, plus legible SKIP/error
// lines — never a silent no-op).
export function createMultiProgress(rows: ProgressRow[]): MultiProgress {
  if (rows.length === 0) return NOOP_MULTI_PROGRESS;
  if (!isatty(process.stderr.fd)) return createPlainMultiProgress(rows);

  const start = Date.now();
  // See createProgress: bound before the gate is installed so the block's own redraws bypass it.
  const writeOut = process.stderr.write.bind(process.stderr);
  const order = rows.map((r) => r.key);
  const n = order.length;
  // renderProgressLine() renders one anonymous bar — with several on screen at once each needs its own
  // identity prefix, or all 8 look identical except for whatever label happens to be showing.
  const keyWidth = Math.max(...order.map((k) => k.length));
  const state = new Map(rows.map((r) => [r.key, { done: 0, total: r.total, label: r.label }]));

  function lineFor(key: string, label: string, doneCount: number, totalCount: number): string {
    const full = `${key.padEnd(keyWidth)} ${renderProgressLine(doneCount, totalCount, Date.now() - start, label)}`;
    return fitToWidth(full, terminalWidth());
  }

  const rendered = new Map(rows.map((r) => [r.key, lineFor(r.key, r.label, 0, r.total)]));

  function paintBlock() {
    writeOut(order.map((k) => rendered.get(k)).join('\n') + '\n');
  }
  paintBlock(); // cursor now sits at "home" — the blank line right after the last row.

  function redrawRow(key: string) {
    const idx = order.indexOf(key);
    const up = n - idx;
    writeOut(`\r${moveUp(up)}\x1b[K${rendered.get(key)}${moveDown(up)}\r`);
  }

  function updateRow(key: string, label: string) {
    const s = state.get(key)!;
    s.label = label;
    rendered.set(key, lineFor(key, label, s.done, s.total));
    redrawRow(key);
  }

  // Erases all n rows and leaves the cursor at the top of the (now blank) block, ready for a log line.
  function eraseBlock() {
    writeOut(`\r${moveUp(n)}`);
    for (let i = 0; i < n; i++) writeOut(i < n - 1 ? '\x1b[K\n' : '\x1b[K');
    writeOut(`\r${moveUp(n - 1)}`);
  }

  // Installed after the first paintBlock(), since the gate's erase/repaint assume a block is already on
  // screen at a known position.
  const release = installStreamGate(eraseBlock, paintBlock, writeOut);

  return {
    forKey(key: string): Progress {
      if (!state.has(key)) return NOOP_PROGRESS; // defensive — every real caller's key came from `rows` itself.
      return {
        update(label: string) {
          updateRow(key, label);
        },
        complete() {
          const s = state.get(key)!;
          s.done += 1;
          updateRow(key, s.label);
        },
        log(message: string) {
          // Bypasses the stream gate (see installStreamGate): a caller that asked for this line knows a
          // bar is on screen, so it prints live at the block's former top row instead of being collected.
          eraseBlock();
          writeOut(`${message}\n`);
          paintBlock();
        },
        finish() {
          // A no-op here, not eraseBlock()+paintBlock() minus this row: erasing one row out of an n-row
          // block without disturbing the others isn't possible with the redraw-in-place scheme this uses —
          // the row just sits at its last rendered state until MultiProgress.finish() clears the whole block.
        },
      };
    },
    finish() {
      eraseBlock();
      release();
    },
  };
}
