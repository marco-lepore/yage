import { describe, expect, it, vi } from "vitest";
import { parseMarkup, splitGraphemes } from "../core/markup.js";
import { DialogueSession } from "../core/session.js";
import { textPages } from "./textPages.js";
import { DialogueTextView } from "./DialogueTextView.js";
import { BoxTextView } from "./BoxTextView.js";
import { BoxLayout } from "./BoxLayout.js";
import { CompositeTextPresenter } from "../composite/CompositeTextPresenter.js";

// Each character occupies a 10 by 10 px square. No renderer or scene is
// mounted, but the real session, markup, layout and clock drive the view.
vi.mock("@yagejs/renderer", async (original) => ({
  ...(await original<object>()),
  measureWrappedText: (
    text: string,
    opts: { wordWrapWidth?: number; style: { wordWrapWidth?: number } },
  ) => {
    const maxWidth = opts.wordWrapWidth ?? opts.style.wordWrapWidth ?? Infinity;
    const length = splitGraphemes(text).length;
    const perLine = Math.max(1, Math.floor(maxWidth / 10));
    const lineCount = Math.ceil(length / perLine);
    return {
      width: Math.min(perLine, length) * 10,
      height: lineCount * 10,
      lineCount,
    };
  },
}));

const cfg = {
  textSize: 10,
  lineHeight: 10,
  textColor: 0xffffff,
  charsPerSec: 1,
  layer: "text",
};

function harness(source: string) {
  const box = new BoxLayout({
    ...cfg,
    box: { marginX: 0, marginY: 0, minHeight: 10 },
    nameSize: 0,
    padding: 0,
    choiceGap: 0,
  });
  box.setViewport(30, 10);
  const view = new BoxTextView({ ...cfg, paginate: true }, box);
  const text = new CompositeTextPresenter(view, new DialogueTextView(cfg));
  const caret = vi.fn();
  const completed = vi.fn();
  const markers: [number, boolean][] = [];
  const ticks: number[] = [];
  const auto = vi.fn();
  const extras = {
    present: vi.fn(),
    revealComplete: vi.fn(),
    completeReveal: vi.fn(),
  };
  const session = new DialogueSession(
    {
      text,
      choices: {
        present: vi.fn(),
        update: vi.fn(),
        clear: vi.fn(),
        setVisible: vi.fn(),
        highlight: vi.fn(),
      },
      chrome: {
        present: (line) => box.layoutLine(line),
        setContinueVisible: caret,
        setNameplate: vi.fn(),
        setVisible: vi.fn(),
        update: vi.fn(),
      },
    },
    {
      onRevealCompleted: completed,
      onRevealTick: (index) => ticks.push(index),
      onRevealMarker: (token, skipped) => markers.push([token.atChar, skipped]),
      onAutoAdvance: auto,
    },
  );
  session.addChannel(extras);
  session.play({
    id: "pages",
    start: "a",
    nodes: { a: { id: "a", steps: [{ kind: "say", text: source }] } },
  });
  return { box, view, session, caret, completed, ticks, markers, extras, auto };
}
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}
describe("box text pages", () => {
  it("preserves run boundaries, emoji and combining marks, preferring words", () => {
    const p = textPages(
      parseMarkup("hi [b]👨‍👩‍👧‍👦a\u0301bcd[/b]"),
      (s) => splitGraphemes(s).length <= 4,
    );
    expect(
      p.map((page) => [
        page.start,
        page.end,
        page.runs.map((r) => r.text).join(""),
      ]),
    ).toEqual([
      [0, 3, "hi"],
      [3, 7, "👨‍👩‍👧‍👦a\u0301bc"],
      [7, 8, "d"],
    ]);
    expect(p[1]?.runs[0]?.style.bold).toBe(true);
    expect(p[2]?.runs[0]?.style.bold).toBe(true);
  });

  it("never stalls when even a single grapheme is too large", () => {
    expect(
      textPages(parseMarkup("a字"), () => false).map((page) => page.end),
    ).toEqual([1, 2]);
  });

  it("stops a large tick, honours a boundary pause, and completes the line once", async () => {
    const h = harness("abc[pause=1/][sfx=cue/]de🔥");
    h.session.update(20);
    expect(h.markers).toEqual([]);
    expect(h.ticks).toEqual([0, 1, 2]);
    expect(h.view.isPageReady()).toBe(false);
    h.session.update(1);
    h.session.update(0);
    expect(h.markers).toEqual([[3, false]]);
    expect(h.caret).toHaveBeenLastCalledWith(true);
    expect(h.view.isPageReady()).toBe(true);
    expect(h.completed).not.toHaveBeenCalled();
    h.session.advance();
    expect(h.caret).toHaveBeenLastCalledWith(false);
    h.session.update(3);
    await settle();
    expect(h.ticks).toEqual([0, 1, 2, 3, 4, 5]);
    expect(h.completed).toHaveBeenCalledOnce();
    expect(h.extras.present).toHaveBeenCalledOnce();
    expect(h.extras.revealComplete).toHaveBeenCalledOnce();
    h.session.advance();
    await settle();
    expect(h.session.isActive()).toBe(false);
  });

  it("finishes only the current page on a press and retains voice and marker order", async () => {
    const h = harness("ab[sfx=one/]cd[sfx=two/]ef");
    h.session.advance();
    expect(h.markers).toEqual([[2, true]]);
    expect(h.extras.completeReveal).not.toHaveBeenCalled();
    expect(h.view.isPageReady()).toBe(true);
    h.session.advance();
    h.session.update(1);
    expect(h.markers).toEqual([
      [2, true],
      [4, false],
    ]);
    expect(h.ticks).toEqual([3]);
    h.session.advance();
    await settle();
    expect(h.completed).toHaveBeenCalledOnce();
    expect(h.extras.completeReveal).toHaveBeenCalledOnce();
  });

  it("starts the auto delay after a frame finishes typing the page", () => {
    const h = harness("abcdef");
    h.session.setAutoAdvance(1);
    h.session.update(20);
    expect(h.view.isPageReady()).toBe(true);
    h.session.update(1);
    expect(h.view.isPageReady()).toBe(false);
  });

  it("auto-turns intermediate pages without generating a line-level advance event", async () => {
    const h = harness("abcdef");
    h.session.setAutoAdvance(1);
    h.session.advance();
    h.session.update(0.5);
    expect(h.view.isPageReady()).toBe(true);
    h.session.update(0.5);
    expect(h.view.isPageReady()).toBe(false);
    expect(h.auto).not.toHaveBeenCalled();
    h.session.update(3);
    await settle();
    h.session.update(1);
    await settle();
    expect(h.completed).toHaveBeenCalledOnce();
    expect(h.auto).toHaveBeenCalledOnce();
  });

  it("keeps the reveal cursor on resize and when replacing the visible text", () => {
    const h = harness("ab[sfx=cue/]cdef");
    h.session.update(3);
    h.session.advance();
    h.box.setViewport(20, 10);
    h.view.replaceVisible({ text: parseMarkup("ab[sfx=cue/]cdef"), speed: 1 });
    h.session.update(1);
    expect(h.ticks).toEqual([0, 1, 2, 3]);
    expect(h.markers).toEqual([[2, false]]);
    expect(h.view.isPageReady()).toBe(true);
    h.view.clear();
    expect(h.view.advancePage()).toBe(false);
  });

  it("keeps choice prompts and unpaged presentations on the original path", () => {
    const h = harness("abc");
    h.view.present({ text: parseMarkup("abcdef"), speed: 1 }, "choice");
    expect(h.view.advancePage()).toBe(false);
    h.view.update(6);
    expect(h.view.isRevealComplete()).toBe(true);
  });
});
