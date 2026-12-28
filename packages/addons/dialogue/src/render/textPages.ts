import { splitGraphemes } from "../core/markup.js";
import type { ParsedText, TextRun } from "../core/types.js";

/** Only the visible runs are split. Timing and markers stay on the original line. */
export interface TextPage {
  readonly start: number;
  readonly end: number;
  readonly runs: readonly TextRun[];
}

/** Build pages once per layout. Prefer whitespace breaks. Split oversized
 * words only between graphemes, counting separators in the reveal clock even
 * when they sit exactly at the page break. */
export function textPages(
  parsed: ParsedText,
  fits: (text: string) => boolean,
): TextPage[] {
  const full = parsed.runs.map((r) => r.text).join("");
  if (!parsed.length || fits(full)) return [];
  const glyphs = parsed.runs.flatMap((run) => splitGraphemes(run.text));
  const pages: TextPage[] = [];
  let runIndex = 0;
  let runStart = 0;
  let start = 0;
  while (start < glyphs.length) {
    // Grow the probe from the current page. Repeatedly measuring half the
    // remaining book would make short pages quadratic in the book's length.
    const fitsTo = (end: number): boolean =>
      fits(glyphs.slice(start, end).join(""));
    let low = start;
    let high = start + 1;
    while (high < glyphs.length && fitsTo(high)) {
      low = high;
      high = Math.min(glyphs.length, start + 2 * (high - start));
    }
    if (high === glyphs.length && fitsTo(high)) low = high;
    while (high - low > 1) {
      const mid = Math.floor((high + low) / 2);
      if (fitsTo(mid)) low = mid;
      else high = mid;
    }
    // A region smaller than one grapheme must still make progress.
    let stop = Math.max(start + 1, low);
    if (stop < glyphs.length) {
      let boundary = stop;
      while (boundary > start && !/\s/.test(glyphs[boundary]!)) boundary--;
      if (boundary > start) stop = boundary;
    }
    let end = stop;
    while (end < glyphs.length && /\s/.test(glyphs[end]!)) end++;

    const runs: TextRun[] = [];
    while (runIndex < parsed.runs.length && runStart < end) {
      const run = parsed.runs[runIndex]!;
      const next = runStart + run.graphemeCount;
      const from = Math.max(start, runStart);
      const to = Math.min(stop, next);
      if (to > from)
        runs.push({
          text: glyphs.slice(from, to).join(""),
          style: run.style,
          graphemeCount: to - from,
        });
      if (next > end) break;
      runIndex++;
      runStart = next;
    }
    pages.push({ start, end, runs });
    start = end;
  }
  return pages;
}
