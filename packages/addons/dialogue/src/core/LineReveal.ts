/**
 * LineReveal — the headless typewriter clock. Given a {@link ParsedText} (markup
 * already parsed into runs + an ordered {@link RevealToken} stream), a base
 * `charsPerSec`, a per-line speed multiplier, and `update(dt)` ticks, it advances
 * a reveal cursor in **graphemes** (the unit `markup.ts` counts and the renderer
 * splits glyphs by), drains the tokens IN SOURCE ORDER (a `pause` holds, a
 * `marker` fires a {@link RevealBeat}), applies per-run `[speed]`, and fires
 * completion **exactly once** per line.
 *
 * It is renderer-free on purpose: a DOM-overlay or per-word presenter can drive
 * the same reveal logic and map the grapheme cursor onto its own rendering,
 * without pulling the renderer in. The default `DialogueTextView` consumes it
 * and keeps only the SplitText concerns — the code-unit→glyph prefix mapping and
 * per-glyph style fan-out — which LineReveal deliberately does NOT own.
 *
 * What it owns: the reveal cursor, the `ParsedText.tokens` drain (one ordered
 * index over pauses + markers), the hold-to-fast-forward multiplier, the per-line
 * and per-run (`RunStyle.speed`) speeds, and the fired-once completion. What it
 * does NOT own: anything that touches a glyph, a texture, or a layout. Counts are
 * graphemes throughout — it reads the pre-computed grapheme counts off
 * `ParsedText` (`length`, `TextRun.graphemeCount`, a token's `atChar`) and never
 * re-segments.
 */

import type { MarkerToken, ParsedText } from "./types.js";

/**
 * A reveal-time beat the clock emits as the cursor advances: a per-grapheme
 * `tick` (one per revealed grapheme — raw, including whitespace; the host
 * filters) and a `marker` when the cursor reaches a {@link MarkerToken}'s
 * offset. `viaSkip` is true when the marker was drained by {@link
 * LineReveal.complete} (a skip / fast-forward) rather than reached during normal
 * typing, so a host can suppress a loud one-shot that only fired because of a
 * skip click. Ticks are NOT emitted on a skip (replaying dozens at once would
 * machine-gun).
 */
export type RevealBeat =
  | { readonly kind: "tick"; readonly index: number }
  | {
      readonly kind: "marker";
      readonly marker: MarkerToken;
      readonly viaSkip: boolean;
    };

export class LineReveal {
  private parsed: ParsedText | undefined;
  /** Reveal cursor, in graphemes (fractional while typing). */
  private cursor = 0;
  private pauseTimer = 0;
  /** Next un-drained token in `parsed.tokens` (one ordered cursor over pauses +
   *  markers — source order is drain order). */
  private tokenIdx = 0;
  /** Graphemes already ticked (so each grapheme ticks exactly once). */
  private tickCount = 0;
  /** Hold-to-fast-forward rate (1 = normal). */
  private speedMul = 1;
  /** Per-line `say.speed` multiplier (1 = base). */
  private lineSpeed = 1;
  private done = false;
  private completed = false;
  /** Fired exactly once when the line finishes revealing. The consuming view
   *  wires this to the session-owned reveal listener (NOT a public mutable
   *  field a game could clobber). */
  private onComplete: (() => void) | undefined;
  /** Per-grapheme ticks + inline markers, wired by the consuming view to the
   *  session-owned beat listener (like {@link onComplete}, never a public field). */
  private onBeat: ((beat: RevealBeat) => void) | undefined;

  /** @param charsPerSec base reveal rate (graphemes/second), scaled by the
   *   hold, per-line, and per-run multipliers. */
  constructor(private readonly charsPerSec: number) {}

  /**
   * Register the completion listener — fires once per line, the moment the
   * cursor reaches the end (or synchronously from {@link begin} for an empty
   * line, or from {@link complete}). Pass `undefined` to clear.
   */
  setCompletionListener(listener: (() => void) | undefined): void {
    this.onComplete = listener;
  }

  /**
   * Register the reveal-beat listener — per-grapheme ticks and inline markers,
   * in char order, the moment the cursor reaches each. Session-owned (set once,
   * like {@link setCompletionListener}); pass `undefined` to clear.
   */
  setBeatListener(listener: ((beat: RevealBeat) => void) | undefined): void {
    this.onBeat = listener;
  }

  /**
   * Start revealing a new line. Resets the cursor, pauses, and the hold
   * multiplier (a stale fast-forward must not leak into the next line — an
   * active binding re-asserts it on its next poll). An **empty** line
   * (`parsed.length === 0`) is complete immediately and fires the completion
   * listener synchronously, matching the no-typewriter contract.
   */
  begin(parsed: ParsedText, lineSpeed = 1): void {
    this.parsed = parsed;
    this.lineSpeed = lineSpeed > 0 ? lineSpeed : 1;
    this.cursor = 0;
    this.pauseTimer = 0;
    this.tokenIdx = 0;
    this.tickCount = 0;
    this.speedMul = 1;
    this.done = parsed.length === 0;
    this.completed = false;
    // Drain any offset-0 tokens synchronously (a marker-only / length-0 line, a
    // line that opens with a marker, or a leading `[pause/]` that delays the
    // first glyph) — the beat listener is session-owned and wired before begin(),
    // like the completion listener. Tokens come before the empty-line completion:
    // they're part of the line, completion ends it.
    this.drainTokens();
    if (this.done) this.finish();
  }

  /**
   * Swap the line's text under the running clock — a translation of the line
   * on screen. The revealed grapheme count carries over (clamped to the new
   * length), tokens at or before it count as drained, and no beat or
   * completion fires: a finished line stays finished, an unfinished one keeps
   * typing and completes through {@link update} as usual. A pending pause
   * hold is dropped. No-op before the first {@link begin}.
   */
  rebase(parsed: ParsedText): void {
    if (!this.parsed) return;
    this.parsed = parsed;
    this.cursor = this.done
      ? parsed.length
      : Math.min(this.cursor, parsed.length);
    this.pauseTimer = 0;
    let idx = 0;
    while (
      idx < parsed.tokens.length &&
      parsed.tokens[idx]!.atChar <= this.cursor
    ) {
      idx++;
    }
    this.tokenIdx = idx;
    this.tickCount = Math.floor(this.cursor);
  }

  /** Hold-to-fast-forward multiplier (1 = normal, e.g. 4 while skip is held). */
  setSpeedMultiplier(m: number): void {
    this.speedMul = Math.max(1, m);
  }

  /** Advance the reveal cursor by `dt` (seconds). Honours armed pauses and
   *  per-run speed; fires completion once the cursor reaches the end. No-op
   *  after the line is done or before the first {@link begin}. Supply a pageEnd
   *  grapheme offset to stop at a page boundary without ending the line. */
  update(dt: number, pageEnd?: number): void {
    const parsed = this.parsed;
    if (!parsed || this.done) return;
    const limit = this.limit(parsed, pageEnd);
    if (this.pauseTimer > 0) {
      this.pauseTimer = Math.max(0, this.pauseTimer - dt);
    } else {
      // A token sitting exactly at the current cursor (a leading token, or the
      // next one when resuming after a hold) drains before we advance — a marker
      // fires, a pause re-arms (and re-clamps), so the advance is skipped.
      this.drainTokens();
      if (this.pauseTimer === 0) {
        const rate =
          this.charsPerSec *
          this.speedMul *
          this.lineSpeed *
          this.runSpeedAt(this.cursor);
        this.cursor = Math.min(limit, this.cursor + rate * dt);
        // Drain tokens up to the new cursor IN SOURCE ORDER: a marker fires, a
        // pause clamps the cursor back to its offset and stops the drain (so a
        // later token waits for the next hold-resume). emitTicks runs AFTER, so
        // ticks stop at the clamp and glyphs past a [pause] don't reveal early.
        this.drainTokens();
        this.emitTicks();
      }
    }
    if (this.cursor >= parsed.length && this.pauseTimer === 0) this.finish();
  }

  /** Reveal everything now (skip-to-end on a click/tap). Drains any not-yet-fired
   *  markers in order so their consequences still happen (`viaSkip=true` lets a
   *  host suppress a loud one-shot) and blows straight through pending pauses (a
   *  skip ignores holds), but DISCARDS pending ticks — replaying dozens of
   *  typewriter blips at once would machine-gun. Pass a pageEnd offset to
   *  skip only to that grapheme. Only the end of the line fires completion. */
  complete(pageEnd?: number): void {
    const parsed = this.parsed;
    if (!parsed) return;
    this.cursor = this.limit(parsed, pageEnd);
    this.pauseTimer = 0;
    this.drainTokens(true);
    this.tickCount = this.cursor; // swallow the pending ticks
    if (this.cursor === parsed.length) this.finish();
  }

  private limit(parsed: ParsedText, pageEnd: number | undefined): number {
    if (pageEnd === undefined) return parsed.length;
    if (
      !Number.isInteger(pageEnd) ||
      pageEnd < this.cursor ||
      pageEnd > parsed.length
    )
      throw new Error(
        `LineReveal: pageEnd must be an integer between ${this.cursor} and ${parsed.length}, got ${pageEnd}.`,
      );
    return pageEnd;
  }

  /** A pause or marker at the page boundary must drain before the turn. */
  atPageEnd(end: number): boolean {
    const next = this.parsed?.tokens[this.tokenIdx];
    return (
      this.cursor >= end &&
      this.pauseTimer === 0 &&
      (!next || next.atChar > end)
    );
  }

  /** Revealed grapheme count (fractional while typing). The view floors this to
   *  map onto its glyph prefix table. */
  get revealed(): number {
    return this.cursor;
  }

  /** True once the line is fully revealed (also true for an empty line). */
  isComplete(): boolean {
    return this.done;
  }

  /** True while glyphs are still appearing. */
  isRevealing(): boolean {
    return !this.done;
  }

  private finish(): void {
    this.done = true;
    if (this.completed) return;
    this.completed = true;
    this.onComplete?.();
  }

  /**
   * Drain tokens whose offset the cursor has reached, IN SOURCE ORDER. A `marker`
   * emits a beat; a `pause` arms the hold, clamps the cursor to its offset, and
   * STOPS the drain for this frame (a one-frame advance can overshoot the offset,
   * so the clamp keeps glyphs past the beat from popping in early, and a later
   * token waits until the hold resumes). `viaSkip` (from {@link complete}) tags
   * drained markers and blows straight through pauses without holding. Monotonic
   * `tokenIdx` → each token is handled exactly once.
   */
  private drainTokens(viaSkip = false): void {
    const tokens = this.parsed?.tokens;
    if (!tokens) return;
    while (
      this.tokenIdx < tokens.length &&
      this.cursor >= tokens[this.tokenIdx]!.atChar
    ) {
      const tok = tokens[this.tokenIdx]!;
      this.tokenIdx++;
      if (tok.kind === "marker") {
        this.onBeat?.({ kind: "marker", marker: tok, viaSkip });
      } else if (!viaSkip && tok.seconds > 0) {
        this.pauseTimer = tok.seconds;
        this.cursor = Math.min(this.cursor, tok.atChar);
        return; // hold here this frame; later tokens wait
      }
    }
  }

  /** Emit a `tick` for each grapheme newly revealed since the last call (raw —
   *  no whitespace test; the host filters). Multiple in order on a large-dt
   *  frame; `tickCount` is monotonic so none repeat. */
  private emitTicks(): void {
    const next = Math.floor(this.cursor);
    for (let i = this.tickCount; i < next; i++) {
      this.onBeat?.({ kind: "tick", index: i });
    }
    this.tickCount = next;
  }

  /** Reveal speed multiplier for whichever run the cursor currently sits in. */
  private runSpeedAt(reveal: number): number {
    const parsed = this.parsed;
    if (!parsed) return 1;
    const at = Math.floor(reveal);
    let acc = 0;
    for (const run of parsed.runs) {
      if (at < acc + run.graphemeCount) return run.style.speed ?? 1;
      acc += run.graphemeCount;
    }
    return 1;
  }
}
