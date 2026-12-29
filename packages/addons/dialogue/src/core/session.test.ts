import { afterEach, describe, expect, it, vi } from "vitest";
import { createRandomService, ErrorBoundary, Logger } from "@yagejs/core";

import { DialogueSession } from "./session.js";
import { MemoryVariableStorage, cells, compose } from "./vars.js";
import { DialoguePlayError } from "./validate.js";
import type {
  AvatarChannel,
  ChoiceChannel,
  ChoiceContext,
  ChromeChannel,
  DialogueChannels,
  PresentedChoice,
  PresentedLine,
  TextChannel,
} from "./session.js";
import type {
  Command,
  DialogueScript,
  LoadedSpeaker,
  MarkerToken,
  SpeakerDef,
} from "./types.js";
import type { RevealBeat } from "./LineReveal.js";
import { interpolateDialogueText, type I18nAdapter } from "./i18n.js";
import { parseExpr } from "./expr-parse.js";

/**
 * A controllable text channel. Reveal does NOT advance on its own — a test
 * calls `finishReveal()` to simulate the typewriter completing, which is how we
 * exercise the Session's reveal-gating (continue caret, afterReveal commands,
 * auto-advance clock) without any renderer.
 */
class StubText implements TextChannel {
  readonly presented: PresentedLine[] = [];
  cleared = 0;
  completeRevealCalls = 0;
  speedMultiplier = 1;
  /** Last value passed to setVisible. */
  visible = false;
  private revealing = false;
  private revealListener?: (() => void) | undefined;
  private beatListener?: ((beat: RevealBeat) => void) | undefined;

  present(line: PresentedLine): void {
    this.presented.push(line);
    this.revealing = true; // start "typing"; stays revealing until finishReveal()
  }
  /** Lines swapped in place by `retranslate` (reveal state untouched). */
  readonly replaced: PresentedLine[] = [];
  replaceVisible(line: PresentedLine): void {
    this.replaced.push(line);
  }
  completeReveal(): void {
    this.completeRevealCalls += 1;
    this.finishReveal();
  }
  isRevealComplete(): boolean {
    return !this.revealing;
  }
  isRevealing(): boolean {
    return this.revealing;
  }
  setSpeedMultiplier(m: number): void {
    this.speedMultiplier = m;
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
  }
  update(): void {}
  clear(): void {
    this.cleared += 1;
    this.revealing = false;
  }
  setRevealListener(listener: (() => void) | undefined): void {
    this.revealListener = listener;
  }
  setBeatListener(listener: ((beat: RevealBeat) => void) | undefined): void {
    this.beatListener = listener;
  }
  /** Test hook: simulate the typewriter finishing the current line. */
  finishReveal(): void {
    if (!this.revealing) return;
    this.revealing = false;
    this.revealListener?.();
  }
  /** Test hook: emit a reveal beat (tick/marker) to the Session. */
  fireBeat(beat: RevealBeat): void {
    this.beatListener?.(beat);
  }
  get lastText(): string {
    const last = this.presented[this.presented.length - 1];
    return last ? last.text.runs.map((r) => r.text).join("") : "";
  }
}

class StubChoices implements ChoiceChannel {
  update = vi.fn<(dt: number) => void>();
  presented: {
    choices: readonly PresentedChoice[];
    context: ChoiceContext | undefined;
  }[] = [];
  highlights: number[] = [];
  cleared = 0;
  /** Recorded setVisible(...) calls. */
  visibles: boolean[] = [];
  onChoiceChosen?: (position: number) => void;
  private owns = false;

  present(choices: readonly PresentedChoice[], context?: ChoiceContext): void {
    this.presented.push({ choices, context });
  }
  highlight(position: number): void {
    this.highlights.push(position);
  }
  setVisible(visible: boolean): void {
    this.visibles.push(visible);
  }
  clear(): void {
    this.cleared += 1;
  }
  ownsPrompt(): boolean {
    return this.owns;
  }
  setOwnsPrompt(v: boolean): void {
    this.owns = v;
  }
  get lastLabels(): string[] {
    const last = this.presented[this.presented.length - 1];
    return last ? last.choices.map((c) => c.label) : [];
  }
}

class StubAvatar implements AvatarChannel {
  speakers: (LoadedSpeaker | undefined)[] = [];
  expressions: (string | undefined)[] = [];
  speaking: boolean[] = [];
  visibles: boolean[] = [];
  /** Line-driven hook: records each present, including the undefined clear. */
  presents: (PresentedLine | undefined)[] = [];
  /** Raw inline markers the Session fanned in (no name-matching by the Session). */
  markers: MarkerToken[] = [];
  setSpeaker(speaker: LoadedSpeaker | undefined): void {
    this.speakers.push(speaker);
  }
  setExpression(expression: string | undefined): void {
    this.expressions.push(expression);
  }
  setSpeaking(speaking: boolean): void {
    this.speaking.push(speaking);
  }
  present(line: PresentedLine | undefined): void {
    this.presents.push(line);
  }
  /** Interprets the `[expression=…/]` marker itself, like the bundled presenters. */
  marker(marker: MarkerToken): void {
    this.markers.push(marker);
    if (marker.name === "expression")
      this.setExpression(marker.props["expression"]);
  }
  setVisible(visible: boolean): void {
    this.visibles.push(visible);
  }
  update(): void {}
}

class StubChrome implements ChromeChannel {
  nameplates: { name: string | undefined; color?: number }[] = [];
  continueVisible: boolean[] = [];
  presented: (PresentedLine | undefined)[] = [];
  /** Recorded setVisible(...) calls. */
  visibles: boolean[] = [];
  setNameplate(name: string | undefined, color?: number): void {
    this.nameplates.push({ name, ...(color !== undefined ? { color } : {}) });
  }
  setContinueVisible(visible: boolean): void {
    this.continueVisible.push(visible);
  }
  setVisible(visible: boolean): void {
    this.visibles.push(visible);
  }
  present(line: PresentedLine | undefined): void {
    this.presented.push(line);
  }
  update(): void {}
}

interface Harness {
  readonly session: DialogueSession;
  readonly text: StubText;
  readonly choices: StubChoices;
  readonly avatar: StubAvatar;
  readonly chrome: StubChrome;
}

function makeHarness(
  opts?: ConstructorParameters<typeof DialogueSession>[1],
): Harness {
  const text = new StubText();
  const choices = new StubChoices();
  const avatar = new StubAvatar();
  const chrome = new StubChrome();
  const channels: DialogueChannels = { text, choices, avatar, chrome };
  const session = new DialogueSession(channels, opts);
  return { session, text, choices, avatar, chrome };
}

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * The underlying runner steps async (it may `await` blocking commands), so
 * crossing a non-`say` step — branching off a choice, hitting `end`, following
 * a `goto` — lands the next `present()` on the microtask queue. Drain a few
 * turns so a test can assert the settled state.
 */
async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe("DialogueSession — line sequencing & reveal gating", () => {
  const twoLines: DialogueScript = {
    id: "two",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "say", text: "one" },
          { kind: "say", text: "two" },
        ],
      },
    },
  };

  it("presents the first line and hides the continue caret until reveal completes", async () => {
    const h = makeHarness();
    h.session.play(twoLines);
    expect(h.session.isActive()).toBe(true);
    expect(h.text.lastText).toBe("one");
    // Caret is hidden at present-time (and again by the initial stop()); the
    // important invariant is that it has NOT yet been made visible.
    expect(h.chrome.continueVisible).not.toContain(true);

    h.text.finishReveal();
    // handleRevealComplete awaits afterReveal commands before showing the caret,
    // so flush the microtask queue before asserting the settled state.
    await flush();
    // After reveal: caret shown, avatar stops "speaking".
    expect(h.chrome.continueVisible.at(-1)).toBe(true);
    expect(h.avatar.speaking.at(-1)).toBe(false);
  });

  it("advance() while revealing completes the reveal instead of stepping", () => {
    const h = makeHarness();
    h.session.play(twoLines);
    h.session.advance(); // still typing → completeReveal, NOT next line
    expect(h.text.completeRevealCalls).toBe(1);
    expect(h.text.lastText).toBe("one"); // did not move to "two"
  });

  it("advance() once revealed steps to the next line", async () => {
    const h = makeHarness();
    h.session.play(twoLines);
    h.text.finishReveal();
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("advancing off the last line ends the conversation", async () => {
    const ended = vi.fn();
    const h = makeHarness({ onEnded: ended });
    h.session.play(twoLines);
    h.text.finishReveal();
    h.session.advance(); // → "two"
    await flush();
    h.text.finishReveal();
    h.session.advance(); // off the end
    await flush();
    expect(ended).toHaveBeenCalledWith({ scriptId: "two" });
    expect(h.session.isActive()).toBe(false);
  });

  it("emits onStarted / onLine / onEnded with plain (markup-stripped) text", async () => {
    const onStarted = vi.fn();
    const onLine = vi.fn();
    const onEnded = vi.fn();
    const h = makeHarness({ onStarted, onLine, onEnded });
    const script: DialogueScript = {
      id: "events",
      start: "a",
      nodes: {
        a: { id: "a", steps: [{ kind: "say", text: "[b]bold[/b] line" }] },
      },
    };
    h.session.play(script);
    expect(onStarted).toHaveBeenCalledWith({ scriptId: "events" });
    expect(onLine).toHaveBeenCalledWith({
      speaker: undefined,
      text: "bold line",
    });
    h.text.finishReveal();
    h.session.advance();
    await flush();
    expect(onEnded).toHaveBeenCalledWith({ scriptId: "events" });
  });
});

describe("DialogueSession — auto-advance clock", () => {
  it("auto-advances after autoAdvance once the line is fully revealed", async () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "auto",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one", autoAdvance: 0.1 },
            { kind: "say", text: "two" },
          ],
        },
      },
    };
    h.session.play(script);
    // Clock should not tick before reveal completes.
    h.session.update(0.5);
    expect(h.text.lastText).toBe("one");

    h.text.finishReveal(); // settles reveal; the auto-timer is armed async
    await flush(); // let handleRevealComplete arm the 0.1s timer
    h.session.update(0.06);
    expect(h.text.lastText).toBe("one"); // not yet
    h.session.update(0.06); // total 0.12s > 0.1s → advance
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  const twoPlain: DialogueScript = {
    id: "auto-default",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "say", text: "one" },
          { kind: "say", text: "two" },
        ],
      },
    },
  };

  it("setAutoAdvance default advances lines that lack their own autoAdvance", async () => {
    const h = makeHarness();
    h.session.setAutoAdvance(0.1);
    h.session.play(twoPlain);
    h.text.finishReveal();
    await flush();
    h.session.update(0.06);
    expect(h.text.lastText).toBe("one"); // 0.06s < 0.1s, still waiting
    h.session.update(0.06); // 0.12s > 0.1s → advance via the default
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("a per-line autoAdvance overrides the setAutoAdvance default", async () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "override",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one", autoAdvance: 0.05 },
            { kind: "say", text: "two" },
          ],
        },
      },
    };
    h.session.setAutoAdvance(5); // long default, should be ignored on line one
    h.session.play(script);
    h.text.finishReveal();
    await flush();
    h.session.update(0.06); // 0.06s > the per-line 0.05s → advance
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("setAutoAdvance(null) leaves lines waiting for a manual advance", async () => {
    const h = makeHarness();
    h.session.setAutoAdvance(0.1);
    h.session.setAutoAdvance(null); // turned back off
    h.session.play(twoPlain);
    h.text.finishReveal();
    await flush();
    h.session.update(10);
    expect(h.text.lastText).toBe("one"); // never auto-advances
  });

  it("toggling setAutoAdvance on a revealed line arms it immediately", async () => {
    const h = makeHarness();
    h.session.play(twoPlain);
    h.text.finishReveal(); // line one sits revealed, no timer armed
    await flush();
    h.session.update(10);
    expect(h.text.lastText).toBe("one"); // still parked (auto off)
    h.session.setAutoAdvance(0.1); // arm now, mid-line
    h.session.update(0.12);
    await flush();
    expect(h.text.lastText).toBe("two");
  });
});

describe("DialogueSession — i18n & interpolation", () => {
  it("interpolates variables into line text and speaker names", () => {
    const onLine = vi.fn();
    const h = makeHarness({ onLine });
    const hero: SpeakerDef = { name: "{playerName}" };
    const script: DialogueScript = {
      id: "i18n",
      start: "a",
      speakers: { hero },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", speaker: "hero", text: "Hi, I am {playerName}" },
          ],
        },
      },
    };
    h.session.play(script, {
      storage: new MemoryVariableStorage({ playerName: "Mara" }),
    });
    expect(onLine).toHaveBeenCalledWith({
      speaker: "Mara",
      text: "Hi, I am Mara",
    });
    expect(h.chrome.nameplates.at(-1)).toEqual({ name: "Mara" });
  });

  it("interpolation reads a live storage value at each present", async () => {
    const onLine = vi.fn();
    const h = makeHarness({ onLine });
    let gold = 5; // the host's game state, behind a cells getter
    const script: DialogueScript = {
      id: "live-gold",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "You have {gold} gold." },
            { kind: "say", text: "Now {gold}." },
          ],
        },
      },
    };
    h.session.play(script, { storage: cells({ gold: () => gold }) });
    expect(onLine).toHaveBeenLastCalledWith({
      speaker: undefined,
      text: "You have 5 gold.",
    });
    gold = 9; // changes between the two presents
    h.text.finishReveal();
    h.session.advance();
    await flush();
    // The already-shown line never re-renders; the NEXT line sees the new value.
    expect(onLine).toHaveBeenLastCalledWith({
      speaker: undefined,
      text: "Now 9.",
    });
  });

  it("a stored value wins over a declared default (seed-if-absent)", () => {
    const onLine = vi.fn();
    const h = makeHarness({ onLine });
    const script: DialogueScript = {
      id: "var-override",
      start: "a",
      declare: { name: "stranger" },
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "Hi, {name}." }] } },
    };
    h.session.play(script, {
      storage: new MemoryVariableStorage({ name: "Mara" }),
    });
    expect(onLine).toHaveBeenCalledWith({
      speaker: undefined,
      text: "Hi, Mara.",
    });
  });
});

describe("DialogueSession — choices", () => {
  const choiceScript: DialogueScript = {
    id: "ch",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "choice",
            text: "pick one",
            options: [
              { text: "left", target: "L" },
              { text: "right", target: "R" },
            ],
          },
        ],
      },
      L: { id: "L", steps: [{ kind: "say", text: "went-left" }] },
      R: { id: "R", steps: [{ kind: "say", text: "went-right" }] },
    },
  };

  it("presents resolved choice labels and highlights the first", () => {
    const onChoiceShown = vi.fn();
    const h = makeHarness({ onChoiceShown });
    h.session.play(choiceScript);
    expect(h.session.isChoosing()).toBe(true);
    expect(h.choices.lastLabels).toEqual(["left", "right"]);
    expect(h.choices.highlights.at(-1)).toBe(0);
    expect(onChoiceShown).toHaveBeenCalledWith({ options: ["left", "right"] });
  });

  it("moveSelection wraps and highlights; confirm commits the selected option", async () => {
    const onChoiceMade = vi.fn();
    const h = makeHarness({ onChoiceMade });
    h.session.play(choiceScript);
    h.session.moveSelection(-1); // wraps from 0 → 1 (right)
    expect(h.choices.highlights.at(-1)).toBe(1);
    h.session.confirm();
    expect(onChoiceMade).toHaveBeenCalledWith({ index: 1, text: "right" });
    await flush();
    expect(h.text.lastText).toBe("went-right");
  });

  it("advance() during a choice confirms the current selection", async () => {
    const h = makeHarness();
    h.session.play(choiceScript);
    h.session.advance(); // confirms default selection (0 → left)
    await flush();
    expect(h.text.lastText).toBe("went-left");
  });

  it("choose(optionIndex) commits by original option index", () => {
    const onChoiceMade = vi.fn();
    const h = makeHarness({ onChoiceMade });
    h.session.play(choiceScript);
    h.session.choose(1);
    expect(onChoiceMade).toHaveBeenCalledWith({ index: 1, text: "right" });
  });

  it("a pointer commit via onChoiceChosen routes through the Session", () => {
    const onChoiceMade = vi.fn();
    const h = makeHarness({ onChoiceMade });
    h.session.play(choiceScript);
    // The Session wires the channel's pointer-commit callback in its ctor.
    h.choices.onChoiceChosen?.(1);
    expect(onChoiceMade).toHaveBeenCalledWith({ index: 1, text: "right" });
  });

  it("selectAt highlights by absolute position without wrapping", () => {
    const h = makeHarness();
    h.session.play(choiceScript);
    h.session.selectAt(1);
    expect(h.choices.highlights.at(-1)).toBe(1);
    const before = h.choices.highlights.length;
    h.session.selectAt(99); // out of range → ignored
    h.session.selectAt(1); // same as current → ignored
    expect(h.choices.highlights.length).toBe(before);
  });

  it("when the presenter owns the prompt, the chrome + body text are suppressed", () => {
    const h = makeHarness();
    h.choices.setOwnsPrompt(true);
    h.session.play(choiceScript);
    // The covert setNameplate(undefined) hide-all is gone: the chrome's
    // content is cleared via present(undefined) and it is hidden with an explicit
    // setVisible(false); the body text is cleared, not presented.
    expect(h.chrome.presented.at(-1)).toBeUndefined();
    expect(h.chrome.visibles.at(-1)).toBe(false);
    expect(h.choices.visibles.at(-1)).toBe(true);
    expect(h.text.presented).toHaveLength(0);
    expect(h.text.cleared).toBeGreaterThan(0);
  });
});

describe("DialogueSession — the line before a choice (meta.lastline)", () => {
  const speakers: Record<string, SpeakerDef> = {
    mae: { name: "Mae" },
  };
  const script = (
    choiceExtra: Record<string, unknown> = {},
    lastline = true,
  ): DialogueScript =>
    ({
      id: "last",
      start: "a",
      speakers,
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              speaker: "mae",
              text: "Tea [sfx=bell/]now?",
              view: "bubble",
              expression: "happy",
              ...(lastline ? { meta: { lastline: true } } : {}),
            },
            {
              kind: "choice",
              options: [{ text: "Yes" }, { text: "No" }],
              ...choiceExtra,
            },
          ],
        },
      },
    }) as DialogueScript;

  const toChoice = async (h: Harness): Promise<void> => {
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
  };

  it("stays on screen with the options: text and chrome untouched, line passed as the prompt", async () => {
    const onLine = vi.fn();
    const h = makeHarness({ onLine });
    h.session.play(script());
    const presentedLine = h.text.presented.at(-1)!;
    const cleared = h.text.cleared;
    const chromePresents = h.chrome.presented.length;
    const nameplates = h.chrome.nameplates.length;
    await toChoice(h);
    // Played once, as a line: one present, one onLine, nothing re-typed.
    expect(h.text.presented).toHaveLength(1);
    expect(onLine).toHaveBeenCalledTimes(1);
    expect(h.text.cleared).toBe(cleared);
    expect(h.chrome.presented).toHaveLength(chromePresents);
    expect(h.chrome.nameplates).toHaveLength(nameplates);
    expect(h.text.visible).toBe(true);
    // The avatar keeps the line's speaker and face.
    expect(h.avatar.expressions.at(-1)).toBe("happy");
    const ctx = h.choices.presented.at(-1)!.context!;
    expect(ctx.prompt).toBe(presentedLine.text);
    expect(ctx.speaker?.name).toBe("Mae");
    expect(ctx.view).toBe("bubble");
  });

  for (const owns of [false, true]) {
    it(`skip() while the line is typing finishes it before its options open${owns ? " (presenter owns the prompt)" : ""}`, async () => {
      const order: string[] = [];
      const h = makeHarness({
        onRevealMarker: (m, viaSkip) =>
          order.push(`marker:${m.name}:${viaSkip}`),
        onChoiceShown: () => order.push("choices"),
      });
      h.choices.setOwnsPrompt(owns);
      // The typewriter drains the line's remaining markers when completed.
      const complete = h.text.completeReveal.bind(h.text);
      h.text.completeReveal = () => {
        const marker = h.text.presented.at(-1)!.text.tokens[0] as MarkerToken;
        h.text.fireBeat({ kind: "marker", marker, viaSkip: true });
        complete();
      };
      h.session.play(script());
      expect(h.text.isRevealing()).toBe(true);
      h.session.skip();
      await flush();
      await flush();
      expect(h.session.isChoosing()).toBe(true);
      expect(h.text.completeRevealCalls).toBe(1);
      expect(order).toEqual(["marker:sfx:true", "choices"]);
      expect(h.text.presented).toHaveLength(1);
    });
  }

  for (const owns of [false, true]) {
    it(`a marker handler that plays another conversation during that finish wins${owns ? " (presenter owns the prompt)" : ""}`, async () => {
      const other: DialogueScript = {
        id: "other",
        start: "x",
        nodes: { x: { id: "x", steps: [{ kind: "say", text: "Elsewhere." }] } },
      };
      let clearedAtPlay = -1;
      const shown = vi.fn();
      const h = makeHarness({
        onRevealMarker: () => {
          h.session.play(other);
          clearedAtPlay = h.text.cleared;
        },
        onChoiceShown: shown,
      });
      h.choices.setOwnsPrompt(owns);
      const complete = h.text.completeReveal.bind(h.text);
      h.text.completeReveal = () => {
        const marker = h.text.presented.at(-1)!.text.tokens[0] as MarkerToken;
        h.text.fireBeat({ kind: "marker", marker, viaSkip: true });
        complete();
      };
      h.session.play(script());
      h.session.skip();
      await flush();
      await flush();
      expect(shown).not.toHaveBeenCalled();
      expect(h.choices.presented).toHaveLength(0);
      expect(h.session.isChoosing()).toBe(false);
      expect(h.text.lastText).toBe("Elsewhere.");
      // Nothing cleared the new run's line after it was presented.
      expect(h.text.cleared).toBe(clearedAtPlay);
      expect(h.chrome.presented.at(-1)?.text.runs[0]?.text).toBe("Elsewhere.");
    });
  }

  it("a presenter that owns the prompt gets the line; its markers fired once, while it played", async () => {
    const onRevealMarker = vi.fn();
    const h = makeHarness({ onRevealMarker });
    h.choices.setOwnsPrompt(true);
    h.session.play(script());
    const marker = h.text.presented.at(-1)!.text.tokens[0] as MarkerToken;
    h.text.fireBeat({ kind: "marker", marker, viaSkip: false });
    await toChoice(h);
    expect(onRevealMarker).toHaveBeenCalledTimes(1);
    const ctx = h.choices.presented.at(-1)!.context!;
    expect(ctx.prompt?.runs.map((r) => r.text).join("")).toBe("Tea now?");
    expect(h.text.presented).toHaveLength(1);
  });

  it("a choice with its own prompt replaces the line", async () => {
    const h = makeHarness();
    h.session.play(script({ text: "Pick one" }));
    await toChoice(h);
    expect(h.text.lastText).toBe("Pick one");
    expect(h.choices.presented.at(-1)!.context!.prompt?.runs[0]?.text).toBe(
      "Pick one",
    );
  });

  it("without meta.lastline the choice clears the line as before", async () => {
    const h = makeHarness();
    h.session.play(script({}, false));
    const cleared = h.text.cleared;
    await toChoice(h);
    expect(h.text.cleared).toBe(cleared + 1);
    expect(h.choices.presented.at(-1)!.context!.prompt?.length).toBe(0);
  });

  it("retranslate re-resolves the kept line in place", async () => {
    let lang = "en";
    const i18n: I18nAdapter = {
      get locale() {
        return lang;
      },
      resolve: (text, values) =>
        interpolateDialogueText(
          typeof text === "string"
            ? text
            : lang === "it"
              ? "Tè ora?"
              : text.fallback,
          values ?? {},
        ),
    };
    const h = makeHarness({ i18n });
    const base = script();
    const steps = base.nodes["a"]!.steps;
    h.session.play({
      ...base,
      nodes: {
        a: {
          id: "a",
          steps: [
            { ...steps[0]!, text: { key: "tea", fallback: "Tea now?" } },
            steps[1]!,
          ],
        } as DialogueScript["nodes"][string],
      },
    } as DialogueScript);
    await toChoice(h);
    lang = "it";
    h.session.retranslate();
    expect(
      h.text.replaced
        .at(-1)
        ?.text.runs.map((r) => r.text)
        .join(""),
    ).toBe("Tè ora?");
    expect(
      h.choices.presented
        .at(-1)!
        .context!.prompt?.runs.map((r) => r.text)
        .join(""),
    ).toBe("Tè ora?");
    expect(h.text.presented).toHaveLength(1);
  });
});

describe("DialogueSession — the line before a choice, skipped or gated", () => {
  const speakers: Record<string, SpeakerDef> = { mae: { name: "Mae" } };
  const skipScript = (
    qText: string | { key: string; fallback: string } = "Tea [sfx=bell/]now?",
  ): DialogueScript => ({
    id: "skipq",
    start: "a",
    speakers,
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "say", text: "Hello." },
          {
            kind: "say",
            speaker: "mae",
            text: qText,
            view: "bubble",
            expression: "happy",
            voice: "vo_q",
            meta: { lastline: true },
          },
          { kind: "choice", options: [{ text: "Yes" }, { text: "No" }] },
        ],
      },
    },
  });

  const skipToChoice = async (h: Harness): Promise<void> => {
    h.session.skip();
    await flush();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
  };

  for (const owns of [false, true]) {
    it(`skip() shows the question whole, without its effects${owns ? " (presenter owns the prompt)" : ""}`, async () => {
      const onLine = vi.fn();
      const onRevealMarker = vi.fn();
      const h = makeHarness({ onLine, onRevealMarker });
      const extraPresents: PresentedLine[] = [];
      h.session.addChannel({
        present: (line) => void extraPresents.push(line),
      });
      h.choices.setOwnsPrompt(owns);
      h.session.play(skipScript());
      await skipToChoice(h);
      const ctx = h.choices.presented.at(-1)!.context!;
      expect(ctx.prompt?.runs.map((r) => r.text).join("")).toBe("Tea now?");
      expect(ctx.prompt?.tokens).toEqual([]);
      expect(ctx.speaker?.name).toBe("Mae");
      expect(ctx.view).toBe("bubble");
      if (!owns) {
        expect(h.text.lastText).toBe("Tea now?");
        expect(h.text.isRevealComplete()).toBe(true);
        expect(h.text.presented.at(-1)!.voice).toBeUndefined();
        expect(h.chrome.nameplates.at(-1)?.name).toBe("Mae");
        expect(h.text.visible).toBe(true);
      }
      expect(h.avatar.expressions.at(-1)).toBe("happy");
      // Only "Hello." played as a line.
      expect(onLine).toHaveBeenCalledTimes(1);
      expect(onLine).toHaveBeenCalledWith({
        speaker: undefined,
        text: "Hello.",
      });
      expect(onRevealMarker).not.toHaveBeenCalled();
      expect(extraPresents.map((l) => l.text.runs[0]?.text)).toEqual([
        "Hello.",
      ]);
    });
  }

  it("retranslate after a skip re-resolves the question", async () => {
    let lang = "en";
    const i18n: I18nAdapter = {
      get locale() {
        return lang;
      },
      resolve: (text, values) =>
        interpolateDialogueText(
          typeof text === "string"
            ? text
            : lang === "it"
              ? "Tè [sfx=bell/]ora?"
              : text.fallback,
          values ?? {},
        ),
    };
    const h = makeHarness({ i18n });
    h.session.play(skipScript({ key: "tea", fallback: "Tea now?" }));
    await skipToChoice(h);
    lang = "it";
    h.session.retranslate();
    const replaced = h.text.replaced.at(-1)!;
    expect(replaced.text.runs.map((r) => r.text).join("")).toBe("Tè ora?");
    expect(replaced.text.tokens).toEqual([]);
    expect(
      h.choices.presented
        .at(-1)!
        .context!.prompt?.runs.map((r) => r.text)
        .join(""),
    ).toBe("Tè ora?");
  });

  const gated = {
    kind: "choice" as const,
    options: [{ text: "never", condition: "false" }],
  };
  const promptless = {
    kind: "choice" as const,
    options: [{ text: "Go" }],
  };
  const lastA = {
    kind: "say" as const,
    text: "A?",
    meta: { lastline: true },
  };

  it("a line whose option group was passed over is not the next choice's prompt", async () => {
    const h = makeHarness();
    h.session.play({
      id: "gated",
      start: "a",
      nodes: { a: { id: "a", steps: [lastA, gated, promptless] } },
    });
    const cleared = h.text.cleared;
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    expect(h.text.cleared).toBe(cleared + 1);
    expect(h.choices.presented.at(-1)!.context!.prompt?.length).toBe(0);
  });

  it("skip() from such a line keeps the line it reached, not the one it left", async () => {
    const h = makeHarness();
    h.session.play({
      id: "gated-skip",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [lastA, gated, { kind: "say", text: "B." }, promptless],
        },
      },
    });
    const cleared = h.text.cleared;
    await skipToChoice(h);
    expect(h.text.cleared).toBeGreaterThan(cleared);
    expect(h.text.presented).toHaveLength(1);
    expect(h.choices.presented.at(-1)!.context!.prompt?.length).toBe(0);
  });
});

describe("DialogueSession — disabled choices", () => {
  // "Force the door" is gated on `hasKey` (false) but shown disabled with a
  // reason; "Walk away" is always enabled. The runner keeps ≥1 enabled, so the
  // step never soft-locks.
  const disabledScript: DialogueScript = {
    id: "dis",
    start: "a",
    declare: { hasKey: false, str: 8 },
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "choice",
            text: "The door is barred.",
            options: [
              {
                text: "Force the door",
                target: "L",
                condition: "hasKey",
                presentation: "disabled",
                disabledReason: "Requires {str} strength",
              },
              { text: "Walk away", target: "R" },
            ],
          },
        ],
      },
      L: { id: "L", steps: [{ kind: "say", text: "forced" }] },
      R: { id: "R", steps: [{ kind: "say", text: "left" }] },
    },
  };

  it("presents a disabled row with its i18n-resolved reason and highlights the first enabled", () => {
    const onChoiceShown = vi.fn();
    const h = makeHarness({ onChoiceShown });
    h.session.play(disabledScript);
    const row = h.choices.presented.at(-1)!.choices;
    expect(row.map((c) => c.label)).toEqual(["Force the door", "Walk away"]);
    expect(row[0]!.disabled).toBe(true);
    expect(row[0]!.disabledReason).toBe("Requires 8 strength"); // {str} interpolated
    expect(row[1]!.disabled).toBeUndefined();
    // Initial highlight lands on the first ENABLED row (index 1), not row 0.
    expect(h.choices.highlights.at(-1)).toBe(1);
    // The shown-options event still lists every visible label.
    expect(onChoiceShown).toHaveBeenCalledWith({
      options: ["Force the door", "Walk away"],
    });
  });

  it("confirm / choose / pointer-commit all refuse a disabled row", async () => {
    const onChoiceMade = vi.fn();
    const h = makeHarness({ onChoiceMade });
    h.session.play(disabledScript);

    h.session.choose(0); // by original index — disabled, refused
    h.session.confirmAt(0); // by display position — disabled, refused
    h.choices.onChoiceChosen?.(0); // presenter pointer-commit — refused
    expect(onChoiceMade).not.toHaveBeenCalled();

    // The enabled row still commits.
    h.session.confirm(); // selected is the first enabled (Walk away)
    expect(onChoiceMade).toHaveBeenCalledWith({ index: 1, text: "Walk away" });
    await flush();
    expect(h.text.lastText).toBe("left");
  });

  it("selectAt skips a disabled row (cursor stays, no selection event)", () => {
    const onSelectionChanged = vi.fn();
    const h = makeHarness({ onSelectionChanged });
    h.session.play(disabledScript); // selected = 1 (Walk away)
    const before = h.choices.highlights.length;
    h.session.selectAt(0); // disabled row — ignored
    expect(h.choices.highlights.length).toBe(before);
    expect(onSelectionChanged).not.toHaveBeenCalled();
  });

  it("moveSelection skips disabled rows, firing ONE selection-changed for the landed row", () => {
    const onSelectionChanged = vi.fn();
    const script: DialogueScript = {
      id: "nav",
      start: "a",
      declare: { gate: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                { text: "a", target: "z" },
                {
                  text: "b",
                  target: "z",
                  condition: "gate",
                  presentation: "disabled",
                },
                { text: "c", target: "z" },
              ],
            },
          ],
        },
        z: { id: "z", steps: [{ kind: "say", text: "z" }] },
      },
    };
    const h = makeHarness({ onSelectionChanged });
    h.session.play(script); // selected = 0 (a); row 1 (b) disabled
    h.session.moveSelection(1); // skips disabled b → lands on c (display index 2)
    expect(h.choices.highlights.at(-1)).toBe(2);
    expect(onSelectionChanged).toHaveBeenCalledTimes(1);
    expect(onSelectionChanged).toHaveBeenCalledWith({ index: 2, text: "c" });

    // Wrapping the other way also skips the disabled row in one event.
    onSelectionChanged.mockClear();
    h.session.moveSelection(-1); // c → (skip b) → a
    expect(h.choices.highlights.at(-1)).toBe(0);
    expect(onSelectionChanged).toHaveBeenCalledTimes(1);
    expect(onSelectionChanged).toHaveBeenCalledWith({ index: 0, text: "a" });
  });

  it("moveSelection(0) is a no-op — no cursor move, no event", () => {
    const onSelectionChanged = vi.fn();
    const script: DialogueScript = {
      id: "noop",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                { text: "a", target: "z" },
                { text: "b", target: "z" },
              ],
            },
          ],
        },
        z: { id: "z", steps: [{ kind: "say", text: "z" }] },
      },
    };
    const h = makeHarness({ onSelectionChanged });
    h.session.play(script); // selected = 0
    const highlightsBefore = h.choices.highlights.length;
    h.session.moveSelection(0); // explicit no-op: must not advance off row 0
    expect(h.choices.highlights.length).toBe(highlightsBefore);
    expect(onSelectionChanged).not.toHaveBeenCalled();
  });

  it("skips a choice step whose every option is disabled (no soft-lock)", async () => {
    const script: DialogueScript = {
      id: "soft-lock",
      start: "a",
      declare: { ok: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                {
                  text: "x",
                  target: "z",
                  condition: "ok",
                  presentation: "disabled",
                  disabledReason: "no",
                },
              ],
            },
            { kind: "say", text: "fallthrough" },
          ],
        },
        z: { id: "z", steps: [{ kind: "say", text: "z" }] },
      },
    };
    const h = makeHarness();
    h.session.play(script);
    await flush();
    expect(h.session.isChoosing()).toBe(false);
    expect(h.text.lastText).toBe("fallthrough");
  });
});

describe("DialogueSession — timed-choice recipe", () => {
  /**
   * A faithful host-side implementation of the timed-choice recipe, running on a
   * manual clock (the host's own clock — pause is the game's policy). A
   * `choice-timer` command before the choice step stashes `{ seconds, default }`; the
   * timer arms when the menu is shown and commits the default via `choose` on
   * expiry. Re-arm/cancel on EVERY choice-shown is the dangling-timer guard.
   */
  class ChoiceTimer {
    private remaining = -1;
    private pending: { seconds: number; def: number } | undefined;
    private def = 0;
    private session: DialogueSession | undefined;
    /** When false, choice-made does NOT cancel — used to isolate the
     *  choice-shown guard in the dangling-timer test. */
    constructor(private readonly cancelOnChoiceMade = true) {}
    /** Wire the session after the harness exists (avoids a forward `let`). */
    bind(session: DialogueSession): void {
      this.session = session;
    }
    /** The `choice-timer` command handler stashes its params here. */
    arm(seconds: number, def: number): void {
      this.pending = { seconds, def };
    }
    onChoiceShown(): void {
      this.remaining = -1; // guard: drop any prior running timer first…
      if (this.pending) {
        this.remaining = this.pending.seconds; // …then re-arm only if THIS menu is timed
        this.def = this.pending.def;
        this.pending = undefined; // consume — a later untimed menu won't re-arm
      }
    }
    onChoiceMade(): void {
      if (this.cancelOnChoiceMade) this.cancel();
    }
    onEnded(): void {
      this.cancel();
    }
    cancel(): void {
      this.remaining = -1;
      this.pending = undefined;
    }
    get armed(): boolean {
      return this.remaining >= 0;
    }
    /** Host clock tick. */
    tick(dt: number): void {
      if (this.remaining < 0) return;
      this.remaining -= dt;
      if (this.remaining <= 0) {
        const d = this.def;
        this.remaining = -1;
        this.session?.choose(d);
      }
    }
  }

  const TIMEOUT = 5;
  const timedScript: DialogueScript = {
    id: "timed",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "command",
            commands: [{ type: "choice-timer", seconds: TIMEOUT, default: 1 }],
          },
          {
            kind: "choice",
            text: "Quick — what do you do?",
            meta: { timeout: TIMEOUT },
            options: [
              { text: "Fight", target: "fight" },
              { text: "Hesitate", target: "hesitate" }, // index 1 = the default
            ],
          },
        ],
      },
      fight: { id: "fight", steps: [{ kind: "say", text: "fought" }] },
      hesitate: { id: "hesitate", steps: [{ kind: "say", text: "hesitated" }] },
    },
  };

  it("commits the default option on expiry and passes meta.timeout to the presenter", async () => {
    const timer = new ChoiceTimer();
    const h = makeHarness({
      commands: {
        "choice-timer": (cmd) =>
          timer.arm(Number(cmd.seconds), Number(cmd.default)),
      },
      onChoiceShown: () => timer.onChoiceShown(),
      onChoiceMade: () => timer.onChoiceMade(),
      onEnded: () => timer.onEnded(),
    });
    timer.bind(h.session);
    h.session.play(timedScript);
    await flush();

    expect(h.session.isChoosing()).toBe(true);
    // The step's meta rides through to the presenter for a countdown.
    expect(h.choices.presented.at(-1)?.context?.meta).toEqual({
      timeout: TIMEOUT,
    });
    expect(timer.armed).toBe(true);

    // No player input: the timer expires and fires the default (index 1).
    timer.tick(TIMEOUT);
    await flush();
    expect(h.text.lastText).toBe("hesitated");
  });

  it("a manual pick before expiry cancels the timer (default never fires)", async () => {
    const timer = new ChoiceTimer();
    const h = makeHarness({
      commands: {
        "choice-timer": (cmd) =>
          timer.arm(Number(cmd.seconds), Number(cmd.default)),
      },
      onChoiceShown: () => timer.onChoiceShown(),
      onChoiceMade: () => timer.onChoiceMade(),
      onEnded: () => timer.onEnded(),
    });
    timer.bind(h.session);
    h.session.play(timedScript);
    await flush();

    h.session.choose(0); // pick Fight before the timer expires
    await flush();
    expect(timer.armed).toBe(false); // choice-made cancelled it
    timer.tick(TIMEOUT * 2); // late tick — nothing left to fire
    await flush();
    expect(h.text.lastText).toBe("fought");
  });

  it("the choice-shown guard alone defuses a dangling timer reaching a later menu", async () => {
    // Recipe variant that does NOT cancel on choice-made, so the ONLY thing that
    // can stop a stale timer is the re-arm/cancel on the next choice-shown — the
    // guard the docs require verbatim.
    const script: DialogueScript = {
      id: "dangling",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [{ type: "choice-timer", seconds: 0.1, default: 1 }],
            },
            {
              kind: "choice",
              text: "A (timed)",
              options: [
                { text: "to B", target: "b" }, // index 0
                { text: "default A", target: "zA" }, // index 1 (timed default)
              ],
            },
          ],
        },
        b: {
          id: "b",
          steps: [
            {
              kind: "choice",
              text: "B (untimed)",
              options: [
                { text: "stay", target: "b" },
                { text: "go", target: "zB" },
              ],
            },
          ],
        },
        zA: { id: "zA", steps: [{ kind: "say", text: "default-A-fired" }] },
        zB: { id: "zB", steps: [{ kind: "say", text: "left-B" }] },
      },
    };
    const timer = new ChoiceTimer(false); // deliberately NO onChoiceMade cancel
    const h = makeHarness({
      commands: {
        "choice-timer": (cmd) =>
          timer.arm(Number(cmd.seconds), Number(cmd.default)),
      },
      onChoiceShown: () => timer.onChoiceShown(),
      onEnded: () => timer.onEnded(),
    });
    timer.bind(h.session);
    h.session.play(script);
    await flush();
    expect(timer.armed).toBe(true); // menu A armed it

    h.session.choose(0); // reach untimed menu B before expiry
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    // B's choice-shown cancelled the leftover timer (and didn't re-arm — B is
    // untimed). Without the guard it would still be armed for A's default.
    expect(timer.armed).toBe(false);

    timer.tick(10); // long past A's 0.1s timeout
    await flush();
    // No stray default fired into B; we're still choosing on B.
    expect(h.session.isChoosing()).toBe(true);
  });
});

describe("DialogueSession — commands by timing", () => {
  it("attributes a late command rejection to the node that fired it", async () => {
    const boundary = new ErrorBoundary(new Logger());
    const onError = vi.fn();
    const { promise, reject } = Promise.withResolvers<never>();
    const h = makeHarness({
      commands: { ride: () => promise },
      errorBoundary: boundary,
      onError,
    });
    h.session.play({
      id: "journey",
      start: "station",
      nodes: {
        station: {
          id: "station",
          steps: [
            { kind: "command", commands: [{ type: "ride" }], target: "town" },
          ],
        },
        town: { id: "town", steps: [{ kind: "say", text: "Here" }] },
      },
    });
    await flush();
    expect(h.text.lastText).toBe("Here");
    expect(onError).not.toHaveBeenCalled();

    reject("unknown area");
    await flush();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      'command "ride" threw: unknown area',
      "unknown area",
    );
    expect(boundary.getCallbackErrors()).toEqual([
      {
        kind: 'dialogue command "ride" in script "journey" at node "station"',
        error: "unknown area",
      },
    ]);
  });

  it("fires `show`-timed commands when the line appears", async () => {
    const onCommand = vi.fn();
    const h = makeHarness();
    const script: DialogueScript = {
      id: "show-cmd",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "x", commands: [{ type: "sfx", at: "show" }] },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    await Promise.resolve();
    expect(onCommand).toHaveBeenCalledTimes(1);
    expect(onCommand.mock.calls[0]![0]).toMatchObject({ type: "sfx" });
  });

  it("defers `afterReveal` commands until the reveal completes", async () => {
    const onCommand = vi.fn();
    const h = makeHarness();
    const script: DialogueScript = {
      id: "after-cmd",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "x",
              commands: [{ type: "boom", at: "afterReveal" }],
            },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    await Promise.resolve();
    expect(onCommand).not.toHaveBeenCalled(); // not yet — still revealing
    h.text.finishReveal();
    await Promise.resolve();
    expect(onCommand).toHaveBeenCalledTimes(1);
  });

  it("fires `advance`-timed commands as the player leaves the line", async () => {
    const onCommand = vi.fn();
    const h = makeHarness();
    const script: DialogueScript = {
      id: "advance-cmd",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "x",
              commands: [{ type: "leave", at: "advance" }],
            },
            { kind: "say", text: "y" },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    h.text.finishReveal();
    expect(onCommand).not.toHaveBeenCalled();
    h.session.advance();
    await Promise.resolve();
    expect(onCommand).toHaveBeenCalledWith(
      expect.objectContaining({ type: "leave" }),
      expect.objectContaining({ mode: "play" }),
    );
  });

  it("a blocking line-command gates advance until it resolves", async () => {
    let resolveCmd!: () => void;
    const gate = new Promise<void>((r) => (resolveCmd = r));
    const onCommand = vi.fn(() => gate);
    const h = makeHarness();
    const script: DialogueScript = {
      id: "blocking-line",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "one",
              commands: [{ type: "wait", at: "afterReveal", blocking: true }],
            },
            { kind: "say", text: "two" },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    h.text.finishReveal(); // triggers the blocking afterReveal command
    await Promise.resolve();
    // While blocked, advance is ignored (continue caret not yet shown either).
    h.session.advance();
    expect(h.text.lastText).toBe("one");
    resolveCmd();
    await gate;
    await flush();
    // Now the caret is allowed and advancing proceeds.
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("no longer treats `expression` as a built-in command — it needs a handler", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "expr",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [{ type: "expression", value: "happy" }],
            },
            { kind: "say", text: "x" },
          ],
        },
      },
    };
    // The `expression` command was deleted: face changes are SayStep.expression
    // (initial) + the `[expression=…/]` reveal marker (mid-line). With no handler
    // wired, `expression` is now an unknown command and play() rejects up front.
    expect(() => h.session.play(script)).toThrow(DialoguePlayError);
  });

  it("a script-initial SayStep.expression still drives the avatar face", () => {
    const h = makeHarness();
    h.session.play({
      id: "face",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [{ kind: "say", text: "x", expression: "happy" }],
        },
      },
    });
    // The typed setExpression call on present stays — only the COMMAND is gone.
    expect(h.avatar.expressions).toContain("happy");
  });
});

describe("DialogueSession — reveal beats (ticks + markers)", () => {
  const oneLine: DialogueScript = {
    id: "one",
    start: "a",
    nodes: { a: { id: "a", steps: [{ kind: "say", text: "hello" }] } },
  };

  it("fans an [expression] marker to the avatar + onRevealMarker, with NO session name-match", () => {
    const onRevealMarker = vi.fn();
    const h = makeHarness({ onRevealMarker });
    h.session.play(oneLine);
    const marker: MarkerToken = {
      kind: "marker",
      atChar: 0,
      name: "expression",
      props: { expression: "happy" },
    };
    h.text.fireBeat({ kind: "marker", marker, viaSkip: false });
    // The avatar got the RAW marker and interpreted it ITSELF — the session never
    // name-matches; it just hands the marker over.
    expect(h.avatar.markers).toEqual([marker]);
    expect(h.avatar.expressions).toContain("happy");
    // The host event seam fired with the same payload.
    expect(onRevealMarker).toHaveBeenCalledWith(marker, false);
  });

  it("an [sfx] marker reaches a registered extra channel + onRevealMarker; the avatar ignores it", () => {
    const onRevealMarker = vi.fn();
    const h = makeHarness({ onRevealMarker });
    const seen: RevealBeat[] = [];
    h.session.addChannel({ revealBeat: (beat) => seen.push(beat) });
    h.session.play(oneLine);
    const before = h.avatar.expressions.length;
    const marker: MarkerToken = {
      kind: "marker",
      atChar: 1,
      name: "sfx",
      props: { sfx: "ding" },
    };
    h.text.fireBeat({ kind: "marker", marker, viaSkip: false });
    expect(seen).toEqual([{ kind: "marker", marker, viaSkip: false }]);
    expect(onRevealMarker).toHaveBeenCalledWith(marker, false);
    // The avatar saw it (no session match) but didn't change face — name ≠ expression.
    expect(h.avatar.markers).toEqual([marker]);
    expect(h.avatar.expressions.length).toBe(before);
  });

  it("a tick reaches onRevealTick + an extra's revealBeat, but NOT onRevealMarker", () => {
    const onRevealTick = vi.fn();
    const onRevealMarker = vi.fn();
    const h = makeHarness({ onRevealTick, onRevealMarker });
    const seen: RevealBeat[] = [];
    h.session.addChannel({ revealBeat: (beat) => seen.push(beat) });
    h.session.play(oneLine);
    h.text.fireBeat({ kind: "tick", index: 3 });
    expect(onRevealTick).toHaveBeenCalledWith(3);
    expect(onRevealMarker).not.toHaveBeenCalled();
    expect(seen).toEqual([{ kind: "tick", index: 3 }]);
    expect(h.avatar.markers).toEqual([]);
  });

  it("a throwing extra revealBeat is routed to onError, not the conversation", () => {
    const onError = vi.fn();
    const h = makeHarness({ onError });
    h.session.addChannel({
      revealBeat: () => {
        throw new Error("boom");
      },
    });
    h.session.play(oneLine);
    expect(() => h.text.fireBeat({ kind: "tick", index: 0 })).not.toThrow();
    expect(onError).toHaveBeenCalled();
  });
});

describe("DialogueSession — fast-forward & skip", () => {
  it("setFastForward scales the text channel's reveal multiplier", () => {
    const h = makeHarness({ skipMultiplier: 4 });
    const script: DialogueScript = {
      id: "ff",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "x" }] } },
    };
    h.session.play(script);
    h.session.setFastForward(true);
    expect(h.text.speedMultiplier).toBe(4);
    h.session.setFastForward(false);
    expect(h.text.speedMultiplier).toBe(1);
  });

  it("skip() fast-forwards lines until the next choice", async () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "skip",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one" },
            { kind: "say", text: "two" },
            { kind: "choice", options: [{ text: "ok", target: "b" }] },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "b1" }] },
      },
    };
    h.session.play(script);
    h.session.skip();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    // Only the first line was ever presented; "two" was skipped.
    expect(
      h.text.presented.map((l) => l.text.runs.map((r) => r.text).join("")),
    ).toEqual(["one"]);
  });
});

describe("DialogueSession — preview (side-effect-free lookahead)", () => {
  it("preserves direct reads for variables omitted from storage entries", async () => {
    const values = new MemoryVariableStorage({
      go: true,
      target: "destination",
      amount: 41,
      shown: "snapshot",
      blank: null,
    });
    const get = vi.fn((name: string) => values.get(name));
    const h = makeHarness({
      storage: {
        get,
        has: (name) => values.has(name),
        set: (name, value) => values.set(name, value),
        entries: () =>
          [
            ["shown", "snapshot"],
            ["blank", null],
          ] as const,
      },
    });
    h.session.play({
      id: "opaque-preview",
      start: "start",
      nodes: {
        start: {
          id: "start",
          steps: [
            { kind: "say", text: "Ready" },
            {
              kind: "command",
              commands: [],
              condition: "go and blank == null",
              target: "branch",
            },
            { kind: "say", text: "Wrong path" },
          ],
        },
        branch: {
          id: "branch",
          steps: [{ kind: "goto", target: parseExpr("target") }],
        },
        destination: {
          id: "destination",
          steps: [
            {
              kind: "say",
              text: "{shown}: {value}",
              expressions: { value: "amount + 1" },
            },
          ],
        },
      },
    });
    get.mockClear();
    expect(h.session.preview("start").map((line) => line.text)).toEqual([
      "Ready",
      "snapshot: 42",
    ]);
    expect(get).toHaveBeenCalledWith("go");
    expect(get).toHaveBeenCalledWith("target");
    expect(get).toHaveBeenCalledWith("amount");
    expect(get).not.toHaveBeenCalledWith("shown");
    expect(get).not.toHaveBeenCalledWith("blank");
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe("snapshot: 42");
  });

  it("returns linear lines, following goto, stopping at a choice", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "preview",
      start: "a",
      speakers: { npc: { name: "Bee" } },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", speaker: "npc", text: "[b]hi[/b]" },
            { kind: "goto", target: "b" },
          ],
        },
        b: {
          id: "b",
          steps: [
            { kind: "say", text: "second" },
            { kind: "choice", options: [{ text: "x" }] },
          ],
        },
      },
    };
    h.session.play(script);
    const lines = h.session.preview("a");
    expect(lines).toEqual([
      { speaker: "Bee", text: "hi" }, // markup stripped
      { speaker: undefined, text: "second" },
    ]);
  });

  it("follows a conditional command jump using the current var snapshot", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "preview-cond",
      start: "a",
      declare: { go: true },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [], condition: "go", target: "b" },
            { kind: "say", text: "not-taken" },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "taken" }] },
      },
    };
    h.session.play(script);
    expect(h.session.preview("a").map((l) => l.text)).toEqual(["taken"]);
  });
});

describe("DialogueSession — stop / restart", () => {
  it("is active while a blocking command runs before the first line", async () => {
    const h = makeHarness();
    let finish = (): void => {};
    const script: DialogueScript = {
      id: "intro",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "walk", blocking: true }] },
            { kind: "say", text: "hi" },
          ],
        },
      },
    };
    const play = () =>
      h.session.play(script, {
        fallbackCommand: () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      });
    expect(h.session.isActive()).toBe(false);

    play();
    await flush();
    expect(h.text.lastText).toBe("");
    expect(h.session.isActive()).toBe(true);
    h.session.stop();
    expect(h.session.isActive()).toBe(false);

    play();
    finish();
    await flush();
    expect(h.text.lastText).toBe("hi");
    expect(h.session.isActive()).toBe(true);
    h.text.finishReveal();
    h.session.advance();
    await flush();
    expect(h.session.isActive()).toBe(false);
  });

  it("stop() clears all channels and resets to idle", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "stop",
      start: "a",
      nodes: {
        a: { id: "a", steps: [{ kind: "say", speaker: "s", text: "x" }] },
      },
      speakers: { s: { name: "S" } },
    };
    h.session.play(script);
    h.session.stop();
    expect(h.session.isActive()).toBe(false);
    expect(h.text.cleared).toBeGreaterThan(0);
    expect(h.choices.cleared).toBeGreaterThan(0);
    expect(h.avatar.speaking.at(-1)).toBe(false);
    expect(h.avatar.speakers.at(-1)).toBeUndefined();
  });

  it("play() abandons an in-flight conversation before starting the new one", () => {
    const h = makeHarness();
    const first: DialogueScript = {
      id: "first",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "first-line" }] } },
    };
    const second: DialogueScript = {
      id: "second",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "second-line" }] } },
    };
    h.session.play(first);
    h.session.play(second);
    expect(h.text.lastText).toBe("second-line");
    expect(h.session.isActive()).toBe(true);
  });
});

describe("DialogueSession — channels without optional avatar/chrome", () => {
  it("works with only the required text + choices channels", async () => {
    const text = new StubText();
    const choices = new StubChoices();
    const session = new DialogueSession({ text, choices });
    const script: DialogueScript = {
      id: "minimal",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "hi" },
            { kind: "choice", options: [{ text: "bye" }] },
          ],
        },
      },
    };
    session.play(script);
    expect(text.lastText).toBe("hi");
    text.finishReveal();
    session.advance();
    await flush();
    expect(session.isChoosing()).toBe(true);
    expect(choices.lastLabels).toEqual(["bye"]);
  });
});

describe("DialogueSession — command-gate races (regressions)", () => {
  /** A gate the test opens, handed out for commands of `type`. */
  function gatedCommand(type: string) {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const onCommand = vi.fn((cmd: Command) =>
      cmd.type === type ? gate : undefined,
    );
    return { onCommand, open, gate };
  }

  it("an afterReveal batch resolving does not drop the gate of an in-flight blocking show command", async () => {
    const { onCommand, open, gate } = gatedCommand("long");
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f02",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "one",
              commands: [
                { type: "long", at: "show", blocking: true },
                { type: "ping", at: "afterReveal" },
              ],
            },
            { kind: "say", text: "two" },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    await flush(); // blocking show command now in flight
    h.text.finishReveal(); // afterReveal batch fires and resolves immediately
    await flush();
    h.session.advance(); // must still be gated by the show command
    expect(h.text.lastText).toBe("one");
    open();
    await gate;
    await flush();
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("auto-advance is not consumed while a blocking command gates the line (no soft-lock)", async () => {
    const { onCommand, open, gate } = gatedCommand("long");
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f03",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "one",
              autoAdvance: 0.05,
              commands: [{ type: "long", at: "show", blocking: true }],
            },
            { kind: "say", text: "two" },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    await flush();
    h.text.finishReveal(); // arms the 0.05s auto-timer; show command still blocking
    await flush();
    h.session.update(0.1); // timer expires while gated — must not be swallowed
    await flush();
    expect(h.text.lastText).toBe("one");
    open();
    await gate;
    await flush();
    h.session.update(0.02); // retried once unblocked — fires exactly once
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("a second advance during a blocking command step does not re-fire the old line's advance commands", async () => {
    const { onCommand, open, gate } = gatedCommand("wait");
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f04",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "one",
              commands: [{ type: "give", at: "advance" }],
            },
            { kind: "command", commands: [{ type: "wait", blocking: true }] },
            { kind: "say", text: "two" },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    h.text.finishReveal();
    h.session.advance(); // fires "give", steps into the blocking command step
    await flush();
    h.session.advance(); // stale double-advance while the runner awaits "wait"
    await flush();
    const gives = onCommand.mock.calls.filter((c) => c[0].type === "give");
    expect(gives).toHaveLength(1);
    open();
    await gate;
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("skip() fires the displayed line's afterReveal + advance batches in skip mode", async () => {
    const onCommand = vi.fn();
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f05",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "one",
              commands: [
                { type: "leave", at: "advance" },
                { type: "after", at: "afterReveal" },
              ],
            },
            { kind: "say", text: "two", commands: [{ type: "mid" }] },
            { kind: "choice", options: [{ text: "ok" }] },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    h.session.skip(); // line one still revealing
    // skip() now awaits the current line's two batches before the runner walk,
    // so the chain is deeper than one flush() covers.
    await flush();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    // Current line's unfired batches first (afterReveal, then advance), then
    // the skipped line's commands — all in skip mode for idempotent handlers.
    expect(onCommand.mock.calls.map((c) => c[0].type)).toEqual([
      "after",
      "leave",
      "mid",
    ]);
    for (const call of onCommand.mock.calls) {
      expect(call[1]).toMatchObject({ mode: "skip" });
    }
    // "two" was never presented.
    expect(h.text.presented).toHaveLength(1);
  });

  it("skip() does not re-fire afterReveal commands already fired by the reveal", async () => {
    const onCommand = vi.fn();
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f05b",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: "one",
              commands: [{ type: "after", at: "afterReveal" }],
            },
            { kind: "choice", options: [{ text: "ok" }] },
          ],
        },
      },
    };
    h.session.play(script, { fallbackCommand: onCommand });
    h.text.finishReveal(); // fires "after" normally (play mode)
    await flush();
    h.session.skip();
    await flush();
    const afters = onCommand.mock.calls.filter((c) => c[0].type === "after");
    expect(afters).toHaveLength(1);
  });
});

describe("DialogueSession — confirm latch (regressions)", () => {
  const blockingChoice: DialogueScript = {
    id: "f06",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "choice",
            options: [
              {
                text: "left",
                commands: [{ type: "wait", blocking: true }],
                target: "L",
              },
              { text: "right", target: "R" },
            ],
          },
        ],
      },
      L: { id: "L", steps: [{ kind: "say", text: "went-left" }] },
      R: { id: "R", steps: [{ kind: "say", text: "went-right" }] },
    },
  };

  it("mashing confirm during a blocking choice command emits onChoiceMade once", async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const onCommand = vi.fn((cmd: Command) =>
      cmd.type === "wait" ? gate : undefined,
    );
    const onChoiceMade = vi.fn();
    const h = makeHarness({ onChoiceMade });
    h.session.play(blockingChoice, { fallbackCommand: onCommand });
    h.session.confirm();
    h.session.confirm(); // mash — mode is still "choosing" while "wait" is awaited
    h.session.moveSelection(1); // must not move the (committed) selection
    h.session.confirm(); // a third mash can't emit a different index either
    await flush();
    expect(onChoiceMade).toHaveBeenCalledTimes(1);
    expect(onChoiceMade).toHaveBeenCalledWith({ index: 0, text: "left" });
    expect(h.choices.highlights).not.toContain(1);
    open();
    await gate;
    await flush();
    expect(h.text.lastText).toBe("went-left");
  });

  it("the latch releases on the next presentation (a later choice still works)", async () => {
    const onChoiceMade = vi.fn();
    const h = makeHarness({ onChoiceMade });
    const script: DialogueScript = {
      id: "f06b",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "choice", options: [{ text: "first" }] },
            { kind: "choice", options: [{ text: "second" }] },
          ],
        },
      },
    };
    h.session.play(script);
    h.session.confirm();
    await flush();
    h.session.confirm();
    await flush();
    expect(onChoiceMade).toHaveBeenCalledTimes(2);
  });
});

describe("DialogueSession — avatar on choices (regression)", () => {
  it("handleChoice drives the avatar with the choice's speaker", async () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f46",
      start: "a",
      speakers: {
        hero: { name: "Hero" },
        gwen: { name: "Gwen" },
      },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", speaker: "hero", text: "hi", expression: "happy" },
            { kind: "choice", speaker: "gwen", options: [{ text: "x" }] },
          ],
        },
      },
    };
    h.session.play(script);
    h.text.finishReveal();
    h.session.advance();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    // The choice's speaker owns the portrait now; the say-line's expression and
    // talk-state must not linger.
    expect(h.avatar.speakers.at(-1)).toMatchObject({ id: "gwen" });
    expect(h.avatar.expressions.at(-1)).toBeUndefined();
    expect(h.avatar.speaking.at(-1)).toBe(false);
  });

  it("a speakerless choice clears the previous speaker's portrait", async () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "f46b",
      start: "a",
      speakers: { hero: { name: "Hero" } },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", speaker: "hero", text: "hi" },
            { kind: "choice", options: [{ text: "x" }] },
          ],
        },
      },
    };
    h.session.play(script);
    h.text.finishReveal();
    h.session.advance();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    expect(h.avatar.speakers.at(-1)).toBeUndefined();
  });
});

describe("DialogueSession — handle & play-time validation", () => {
  it("play() returns a handle that reads and writes variables", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "handle",
      start: "a",
      declare: { gold: 0 },
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "hi" }] } },
    };
    const handle = h.session.play(script);
    expect(handle.getVars()).toEqual({ gold: 0 });
    handle.setVar("gold", 42);
    expect(handle.getVars()).toEqual({ gold: 42 });
  });

  it("a stale handle no-ops after the conversation is replaced", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "stale",
      start: "a",
      declare: { n: 1 },
      // A fresh storage per play so the persistent default store isn't shared
      // between the two conversations (which would make `setVar` visible).
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "x" }] } },
    };
    const first = h.session.play(script, {
      storage: new MemoryVariableStorage(),
    });
    h.session.play(script, { storage: new MemoryVariableStorage() }); // bumps generation
    first.setVar("n", 99); // stale → no-op
    expect(first.getVars()).toEqual({}); // stale → empty snapshot
  });

  it("a stale blocking command's ctx.setVar does not mutate the storage after replace", async () => {
    // The skill-check seam under a generation race: a slow
    // blocking command captured before the conversation is replaced must not
    // write through when it finally resolves. ctx.setVar and handle.setVar share
    // the same generation-guarded storage view, so the guard covers both.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const storage = new MemoryVariableStorage();
    const h = makeHarness({
      storage,
      commands: {
        slow: async (_cmd, ctx) => {
          await gate;
          ctx.setVar("touched", true); // fires AFTER the conversation is replaced
        },
      },
    });
    const script: DialogueScript = {
      id: "race",
      start: "a",
      declare: { touched: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "slow", blocking: true }] },
            { kind: "say", text: "after" },
          ],
        },
      },
    };
    h.session.play(script); // parks in the blocking command, awaiting the gate
    await flush();
    // Replace with a trivial conversation — stop() bumps the generation.
    h.session.play({
      id: "other",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "new" }] } },
    });
    release(); // resolve the abandoned command; its ctx.setVar must no-op
    await flush();
    expect(storage.get("touched")).toBe(false);
  });

  it("rejects a read name that nothing provides", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "missing-read",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "{gold}" }] } },
    };
    expect(() => h.session.play(script)).toThrow(/reads "gold"/);
  });

  it("rejects an unhandled (non-built-in) command type", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "unhandled",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "give-item" }] },
            { kind: "say", text: "x" },
          ],
        },
      },
    };
    expect(() => h.session.play(script)).toThrow(/no handler for command type/);
  });

  it("a play() that fails validation leaves the running conversation intact", async () => {
    const h = makeHarness();
    const alpha: DialogueScript = {
      id: "alpha",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "alpha" }] } },
    };
    h.session.play(alpha);
    await flush();
    expect(h.session.isActive()).toBe(true);
    expect(h.text.lastText).toBe("alpha");

    // A second play() whose script reads an unprovided name must throw — and,
    // because validation now runs before stop(), it must NOT abandon `alpha`.
    const invalid: DialogueScript = {
      id: "bad",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "{ghost}" }] } },
    };
    const clearsBefore = h.text.cleared;
    expect(() => h.session.play(invalid)).toThrow(/reads "ghost"/);
    expect(h.session.isActive()).toBe(true); // alpha still running
    expect(h.text.lastText).toBe("alpha");
    expect(h.text.cleared).toBe(clearsBefore); // nothing was torn down
  });

  it("a seed the storage can't accept throws a DialoguePlayError, atomically", async () => {
    const h = makeHarness();
    const alpha: DialogueScript = {
      id: "alpha",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "alpha" }] } },
    };
    h.session.play(alpha);
    await flush();
    expect(h.session.isActive()).toBe(true);

    // A pure read-only cells() storage with no writable slot for the declared
    // default — seeding `greeted` must fail cleanly, not as a raw error.
    const readonly = cells({ hp: () => 10 });
    const needsSeed: DialogueScript = {
      id: "needs-seed",
      start: "a",
      declare: { greeted: false },
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "hi" }] } },
    };
    expect(() => h.session.play(needsSeed, { storage: readonly })).toThrow(
      DialoguePlayError,
    );
    expect(() => h.session.play(needsSeed, { storage: readonly })).toThrow(
      /seed declared default "greeted"/,
    );
    // The failed seed ran before stop(), so alpha is untouched.
    expect(h.session.isActive()).toBe(true);
    expect(h.text.lastText).toBe("alpha");
  });
});

describe("DialogueSession — storage model", () => {
  // A choice gated on an item the player is granted mid-conversation.
  it("a give-item command grants a key a later choice gate reads", async () => {
    const inventory = new Set<string>();
    const h = makeHarness({
      functions: { has_item: (id) => inventory.has(String(id)) },
      commands: { "give-item": (cmd) => void inventory.add(String(cmd.id)) },
    });
    const gate = {
      kind: "call" as const,
      fn: "has_item",
      args: [{ kind: "literal" as const, value: "rusty-key" }],
    };
    const script: DialogueScript = {
      id: "key-gate",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [{ type: "give-item", id: "rusty-key" }],
            },
            {
              kind: "choice",
              options: [
                {
                  text: "Hand over the rusty key",
                  target: "give",
                  condition: gate,
                },
                { text: "Say nothing", target: "none" },
              ],
            },
          ],
        },
        give: { id: "give", steps: [{ kind: "say", text: "handed-over" }] },
        none: { id: "none", steps: [{ kind: "say", text: "said-nothing" }] },
      },
    };
    h.session.play(script);
    await flush();
    // Both options are reachable — the key was granted by the earlier command.
    expect(h.choices.lastLabels).toEqual([
      "Hand over the rusty key",
      "Say nothing",
    ]);
    h.session.choose(0);
    await flush();
    expect(h.text.lastText).toBe("handed-over");
  });

  // A blocking skill-check writes a var the next node branches on.
  it("a blocking skill-check ctx.setVar drives the next branch", async () => {
    const h = makeHarness({
      commands: {
        "skill-check": (_cmd, ctx) => {
          ctx.setVar("passed", true);
        },
      },
    });
    const script: DialogueScript = {
      id: "skill",
      start: "a",
      declare: { passed: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [
                { type: "skill-check", stat: "strength", blocking: true },
              ],
            },
            {
              kind: "command",
              commands: [],
              condition: "passed",
              target: "win",
            },
            { kind: "say", text: "lose" },
          ],
        },
        win: { id: "win", steps: [{ kind: "say", text: "win" }] },
      },
    };
    h.session.play(script);
    await flush();
    expect(h.text.lastText).toBe("win");
  });

  it("persists variables across plays on the same session", () => {
    const h = makeHarness();
    const bump: DialogueScript = {
      id: "bump",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [
                {
                  type: "set",
                  var: "count",
                  value: {
                    kind: "binary",
                    op: "+",
                    left: { kind: "varRef", name: "count" },
                    right: { kind: "literal", value: 1 },
                  },
                },
              ],
            },
            { kind: "say", text: "x" },
          ],
        },
      },
    };
    // Seed `count` once via a declared default, then increment across plays.
    const seeded: DialogueScript = { ...bump, declare: { count: 0 } };
    const a = h.session.play(seeded);
    expect(a.getVars().count).toBe(1);
    const b = h.session.play(seeded); // seed-if-absent: NOT reset to 0
    expect(b.getVars().count).toBe(2);
  });

  // The cycling-NPC counter: talk to the same NPC repeatedly, dialogue changes.
  it("a cycling NPC reads a persistent counter to change its line", async () => {
    const h = makeHarness();
    const incr = {
      kind: "binary" as const,
      op: "+" as const,
      left: { kind: "varRef" as const, name: "timesTalked" },
      right: { kind: "literal" as const, value: 1 },
    };
    const script: DialogueScript = {
      id: "npc",
      start: "a",
      declare: { timesTalked: 0 },
      nodes: {
        a: {
          id: "a",
          steps: [
            // Increment on entry, then gate on the (now-persisted) prior count.
            {
              kind: "command",
              commands: [{ type: "set", var: "timesTalked", value: incr }],
            },
            {
              kind: "command",
              commands: [],
              condition: { var: "timesTalked", op: ">", value: 1 },
              target: "again",
            },
            { kind: "say", text: "first-meeting" },
          ],
        },
        again: { id: "again", steps: [{ kind: "say", text: "we-meet-again" }] },
      },
    };
    h.session.play(script);
    await flush();
    expect(h.text.lastText).toBe("first-meeting"); // timesTalked: 0 → 1
    h.session.play(script); // talk again — counter persisted (seed-if-absent skips)
    await flush();
    expect(h.text.lastText).toBe("we-meet-again"); // timesTalked: 1 → 2
  });

  it("a two-way cells accessor lets a `set` expression write through to game state", async () => {
    let gold = 100; // the game owns this; the cell binds it two-way
    const onLine = vi.fn();
    const h = makeHarness({
      onLine,
      storage: compose(
        cells({ gold: { get: () => gold, set: (v) => (gold = Number(v)) } }),
        new MemoryVariableStorage(),
      ),
    });
    const script: DialogueScript = {
      id: "spend",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [
                {
                  type: "set",
                  var: "gold",
                  value: {
                    kind: "binary",
                    op: "-",
                    left: { kind: "varRef", name: "gold" },
                    right: { kind: "literal", value: 50 },
                  },
                },
              ],
            },
            { kind: "say", text: "You have {gold} gold." },
          ],
        },
      },
    };
    h.session.play(script);
    await flush();
    expect(gold).toBe(50); // written through the cells setter
    expect(onLine).toHaveBeenLastCalledWith({
      speaker: undefined,
      text: "You have 50 gold.",
    });
  });

  it("a read-only `set` in an option's commands is reported, not a wedge", async () => {
    // A `set` to a getter-only cell inside an option's commands must be caught +
    // reported, not thrown out of the un-awaited choose() chain (which would
    // freeze the choosing state). The choice still branches.
    const errors: string[] = [];
    const h = makeHarness({
      storage: cells({ hp: () => 10 }),
      onError: (msg) => errors.push(msg),
    });
    const script: DialogueScript = {
      id: "ro-choice",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                {
                  text: "poke",
                  target: "next",
                  commands: [{ type: "set", var: "hp", value: 5 }],
                },
              ],
            },
          ],
        },
        next: { id: "next", steps: [{ kind: "say", text: "after" }] },
      },
    };
    h.session.play(script);
    await flush();
    h.session.choose(0);
    await flush();
    expect(h.text.lastText).toBe("after"); // branched instead of freezing
    expect(errors.some((m) => /read-only/.test(m))).toBe(true);
  });

  it("an expression condition combines storage reads and a function call", async () => {
    let rude = false;
    const h = makeHarness({
      functions: { afford: (cost) => 100 >= Number(cost) },
      storage: cells({ rude: () => rude }),
    });
    const script: DialogueScript = {
      id: "expr-cond",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [],
              // afford(50) and not rude
              condition: {
                kind: "binary",
                op: "and",
                left: {
                  kind: "call",
                  fn: "afford",
                  args: [{ kind: "literal", value: 50 }],
                },
                right: {
                  kind: "unary",
                  op: "not",
                  operand: { kind: "varRef", name: "rude" },
                },
              },
              target: "ok",
            },
            { kind: "say", text: "no" },
          ],
        },
        ok: { id: "ok", steps: [{ kind: "say", text: "yes" }] },
      },
    };
    h.session.play(script);
    await flush();
    expect(h.text.lastText).toBe("yes");
    rude = true;
    h.session.play(script); // re-evaluate with rude flipped
    await flush();
    expect(h.text.lastText).toBe("no");
  });
});

describe("DialogueSession — line-driven avatar", () => {
  const meta = { portrait: "hero", side: "left" };
  const script: DialogueScript = {
    id: "av",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "say", speaker: "hero", text: "hi", meta },
          {
            kind: "choice",
            speaker: "hero",
            text: "well?",
            meta,
            options: [{ text: "ok" }],
          },
        ],
      },
    },
    speakers: { hero: { name: "Hero" } },
  };

  it("calls avatar.present(line) with the line's meta on a say line", () => {
    const h = makeHarness();
    h.session.play(script);
    const last = h.avatar.presents.at(-1);
    expect(last?.meta).toEqual(meta); // line-driven: the avatar sees the meta
    // present runs alongside setSpeaker (both fire for the line).
    expect(h.avatar.speakers.at(-1)?.id).toBe("hero");
  });

  it("calls avatar.present(line) for a choice line too", async () => {
    const h = makeHarness();
    h.session.play(script);
    h.avatar.presents.length = 0;
    h.text.finishReveal(); // finish "hi"
    h.session.advance(); // step off "hi" → into the choice (async)
    await flush();
    expect(h.avatar.presents.some((l) => l?.meta === meta)).toBe(true);
  });

  it("clears the avatar (present(undefined)) on stop and on end", () => {
    const h = makeHarness();
    h.session.play(script);
    h.session.stop();
    expect(h.avatar.presents.at(-1)).toBeUndefined(); // cleared its inset
  });
});

describe("DialogueSession — retranslate", () => {
  /** An adapter whose language flips at runtime; `subscribe` is the controller's concern. */
  function adapter(): { i18n: I18nAdapter; setLocale(l: string): void } {
    let locale = "en";
    const table: Record<string, Record<string, string>> = {
      it: {
        greet: "Ciao {name}",
        ask: "Dove?",
        left: "Sinistra",
        right: "Destra",
        mira: "Mira (it)",
      },
    };
    return {
      setLocale: (l) => void (locale = l),
      i18n: {
        get locale() {
          return locale;
        },
        resolve(text, values) {
          if (typeof text === "string") return text;
          const raw = table[locale]?.[text.key] ?? text.fallback;
          const merged: Record<string, unknown> = { ...text.values, ...values };
          return raw.replace(/\{(\w+)\}/g, (w, n: string) =>
            Object.hasOwn(merged, n) ? String(merged[n]) : w,
          );
        },
      },
    };
  }
  const SCRIPT: DialogueScript = {
    id: "t",
    start: "a",
    speakers: { mira: { name: { key: "mira", fallback: "Mira" } } },
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "say",
            speaker: "mira",
            text: {
              key: "greet",
              fallback: "Hello {name}",
              values: { name: "Ari" },
            },
          },
          {
            kind: "choice",
            text: { key: "ask", fallback: "Where?" },
            options: [
              { text: { key: "left", fallback: "Left" } },
              { text: { key: "right", fallback: "Right" } },
            ],
          },
        ],
      },
    },
  };

  it("re-presents the line on screen in place: new text, same reveal, no events", async () => {
    const a = adapter();
    const events: string[] = [];
    const h = makeHarness({
      i18n: a.i18n,
      onLine: () => events.push("line"),
      onRevealCompleted: () => events.push("reveal"),
      onChoiceShown: () => events.push("choice"),
    });
    h.session.play(SCRIPT);
    expect(h.text.lastText).toBe("Hello Ari");
    expect(h.chrome.nameplates.at(-1)?.name).toBe("Mira");

    a.setLocale("it");
    h.session.retranslate();
    expect(h.text.presented).toHaveLength(1);
    expect(h.text.replaced).toHaveLength(1);
    expect(h.text.replaced[0]!.text.runs.map((r) => r.text).join("")).toBe(
      "Ciao Ari",
    );
    expect(h.chrome.nameplates.at(-1)?.name).toBe("Mira (it)");
    expect(h.text.isRevealing()).toBe(true);
    expect(events).toEqual(["line"]);

    // Completion afterwards reports the translated line.
    h.text.finishReveal();
    await flush();
    expect(events).toEqual(["line", "reveal"]);
  });

  it("re-presents an open choice menu with new labels and keeps the highlighted row", async () => {
    const a = adapter();
    const shown: number[] = [];
    const h = makeHarness({ i18n: a.i18n, onChoiceShown: () => shown.push(1) });
    h.session.play(SCRIPT);
    h.text.finishReveal();
    h.session.advance();
    await flush();
    expect(h.session.isChoosing()).toBe(true);
    h.session.moveSelection(1);
    expect(h.choices.lastLabels).toEqual(["Left", "Right"]);
    expect(shown).toHaveLength(1);

    a.setLocale("it");
    h.session.retranslate();
    expect(h.choices.lastLabels).toEqual(["Sinistra", "Destra"]);
    expect(h.choices.highlights.at(-1)).toBe(1);
    expect(
      h.text.replaced
        .at(-1)!
        .text.runs.map((r) => r.text)
        .join(""),
    ).toBe("Dove?");
    expect(shown).toHaveLength(1);
    h.session.confirm();
    await flush();
    expect(h.session.isChoosing()).toBe(false);
  });

  it("is a no-op when nothing is on screen", () => {
    const a = adapter();
    const h = makeHarness({ i18n: a.i18n });
    h.session.retranslate();
    expect(h.text.replaced).toHaveLength(0);
    expect(h.choices.presented).toHaveLength(0);
  });
});

describe("DialogueSession — retranslate with nothing on screen", () => {
  it("reads no storage once the conversation stopped", () => {
    const h = makeHarness({});
    let reads = 0;
    const script: DialogueScript = {
      id: "idle-retranslate",
      start: "a",
      nodes: {
        a: { id: "a", steps: [{ kind: "say", text: "You have {gold}." }] },
      },
    };
    h.session.play(script, {
      storage: cells({
        gold: () => {
          reads++;
          return 1;
        },
      }),
    });
    const whileShowing = reads;
    expect(whileShowing).toBeGreaterThan(0);

    h.session.stop();
    h.session.retranslate();
    // A getter a game supplies has side effects of its own; an idle locale
    // change must not run one.
    expect(reads).toBe(whileShowing);
  });
});

describe("DialogueSession — play({ start })", () => {
  const script: DialogueScript = {
    id: "hub",
    start: "a",
    nodes: {
      a: { id: "a", steps: [{ kind: "say", text: "A" }] },
      b: { id: "b", steps: [{ kind: "say", text: "B" }] },
    },
  };

  it("begins at the requested node", () => {
    const h = makeHarness();
    h.session.play(script, { start: "b" });
    expect(h.text.lastText).toBe("B");
  });

  it("an unknown start node throws before the running conversation changes", () => {
    const h = makeHarness();
    h.session.play(script);
    expect(() => h.session.play(script, { start: "zzz" })).toThrow(
      DialoguePlayError,
    );
    expect(h.session.isActive()).toBe(true);
    expect(h.text.lastText).toBe("A");
  });
});

describe("DialogueSession — text expressions", () => {
  const script: DialogueScript = {
    id: "expr-text",
    start: "a",
    declare: { gold: 80 },
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "say",
            text: "That leaves {left} of {gold} gold.",
            expressions: { left: "gold - 50" },
          },
          {
            kind: "choice",
            text: "Pay {cost}?",
            expressions: { cost: "50" },
            options: [
              {
                text: "Pay, keeping {rest}",
                expressions: { rest: "gold - 50" },
                target: "b",
              },
              {
                text: "Haggle",
                condition: "false",
                presentation: "disabled",
                disabledReason: "Needs {n} charm",
                expressions: { n: "2 * 3" },
              },
            ],
          },
        ],
      },
      b: { id: "b", steps: [{ kind: "say", text: "Paid." }] },
    },
  };

  it("fills say, prompt, option, and disabled-reason tokens from their expressions", async () => {
    const h = makeHarness();
    const onChoiceMade = vi.fn();
    const withEvents = makeHarness({ onChoiceMade });
    h.session.play(script);
    expect(h.text.lastText).toBe("That leaves 30 of 80 gold.");
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe("Pay 50?");
    expect(h.choices.lastLabels).toEqual(["Pay, keeping 30", "Haggle"]);
    expect(h.choices.presented.at(-1)?.choices[1]?.disabledReason).toBe(
      "Needs 6 charm",
    );

    withEvents.session.play(script);
    withEvents.text.finishReveal();
    await flush();
    withEvents.session.advance();
    await flush();
    withEvents.session.confirm();
    expect(onChoiceMade).toHaveBeenCalledWith({
      index: 0,
      text: "Pay, keeping 30",
    });
  });

  it("evaluates each time the text is shown, after earlier writes", async () => {
    const h = makeHarness();
    h.session.play({
      id: "live",
      start: "a",
      declare: { n: 1 },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "{d}", expressions: { d: "n * 10" } },
            {
              kind: "command",
              commands: [{ type: "set", var: "n", value: "n + 1" }],
            },
            { kind: "say", text: "{d}", expressions: { d: "n * 10" } },
          ],
        },
      },
    });
    expect(h.text.lastText).toBe("10");
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe("20");
  });

  it("preview resolves expressions and follows detours", () => {
    const h = makeHarness();
    h.session.play({
      id: "pv",
      start: "a",
      declare: { n: 2 },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "start" },
            { kind: "detour", target: "b" },
            { kind: "say", text: "{x}", expressions: { x: "n + 1" } },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "aside" }] },
      },
    });
    expect(h.session.preview("a").map((l) => l.text)).toEqual([
      "start",
      "aside",
      "3",
    ]);
  });

  it("preview follows computed goto / detour targets and stops on an unknown one", () => {
    const h = makeHarness();
    const script = (to: string): DialogueScript => ({
      id: "pv-computed",
      start: "a",
      declare: { to },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "start" },
            { kind: "detour", target: { kind: "varRef", name: "to" } },
            { kind: "say", text: "end" },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "aside" }] },
      },
    });
    h.session.play(script("b"));
    expect(h.session.preview("a").map((l) => l.text)).toEqual([
      "start",
      "aside",
      "end",
    ]);
    // A fresh session: the storage keeps `to` across plays.
    const other = makeHarness();
    other.session.play(script("nowhere"));
    expect(other.session.preview("a").map((l) => l.text)).toEqual(["start"]);
  });

  it("a computed target's function calls are checked at play()", () => {
    const h = makeHarness();
    const script: DialogueScript = {
      id: "target-fn",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "goto",
              target: { kind: "call", fn: "next_node", args: [] },
            },
          ],
        },
      },
    };
    expect(() => h.session.play(script)).toThrow(/next_node/);
  });

  it("an expression that reads an unprovided variable fails at play()", () => {
    const h = makeHarness();
    expect(() =>
      h.session.play({
        id: "missing",
        start: "a",
        nodes: {
          a: {
            id: "a",
            steps: [
              { kind: "say", text: "{x}", expressions: { x: "nowhere + 1" } },
            ],
          },
        },
      }),
    ).toThrow(/reads "nowhere"/);
  });
});

describe("DialogueSession — default wait", () => {
  const waitScript = (seconds: unknown): DialogueScript => ({
    id: "wait",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "say", text: "one" },
          {
            kind: "command",
            commands: [{ type: "wait", args: [seconds as number] }],
          },
          { kind: "say", text: "two" },
        ],
      },
    },
  });

  async function toWait(h: Harness): Promise<void> {
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
  }

  it("holds the conversation for args[0] seconds on the session clock", async () => {
    const h = makeHarness();
    h.session.play(waitScript(1));
    await toWait(h);
    expect(h.text.lastText).toBe("one");
    h.session.update(0.6);
    await flush();
    expect(h.text.lastText).toBe("one");
    h.session.update(0.5);
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("freezes while paused", async () => {
    const h = makeHarness();
    h.session.play(waitScript(0.5));
    await toWait(h);
    h.session.setPaused(true);
    h.session.update(1);
    await flush();
    expect(h.text.lastText).toBe("one");
    h.session.setPaused(false);
    h.session.update(0.6);
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("a stop() drops the pending wait", async () => {
    const h = makeHarness();
    h.session.play(waitScript(0.5));
    await toWait(h);
    h.session.stop();
    h.session.update(1);
    await flush();
    expect(h.session.isActive()).toBe(false);
    expect(h.text.lastText).toBe("one");
  });

  it("accepts numeric text", async () => {
    const h = makeHarness();
    h.session.play(waitScript("0.25"));
    await toWait(h);
    h.session.update(0.3);
    await flush();
    expect(h.text.lastText).toBe("two");
  });

  it("a literal bad duration fails play(), naming the node and value", () => {
    const h = makeHarness();
    for (const bad of ["soon", -1, Infinity, undefined]) {
      expect(() => h.session.play(waitScript(bad))).toThrow(DialoguePlayError);
    }
    expect(() => h.session.play(waitScript(-1))).toThrow(
      /"wait" needs a number of seconds >= 0.*node "a".*got -1/,
    );
    const seconds: DialogueScript = {
      id: "wait-seconds",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "wait", seconds: -1 }] },
          ],
        },
      },
    };
    expect(() => h.session.play(seconds)).toThrow(/got -1/);
    // The game's own handler decides what its arguments mean.
    const own = makeHarness({ commands: { wait: () => {} } });
    expect(() => own.session.play(waitScript("soon"))).not.toThrow();
  });

  it("reports a bad duration computed by an expression, without holding", async () => {
    const onError = vi.fn();
    const h = makeHarness({ onError });
    h.session.play({
      id: "wait-expr",
      start: "a",
      declare: { delay: -1 },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one" },
            {
              kind: "command",
              commands: [
                { type: "wait", args: [{ kind: "varRef", name: "delay" }] },
              ],
            },
            { kind: "say", text: "two" },
          ],
        },
      },
    });
    await toWait(h);
    expect(h.text.lastText).toBe("two");
    expect(onError).toHaveBeenCalledWith(
      expect.stringMatching(/ignored "wait".*got -1/),
      undefined,
    );
  });

  it("a game's own wait handler, or its fallback, replaces the default", async () => {
    const own = vi.fn();
    const h = makeHarness({ commands: { wait: own } });
    h.session.play(waitScript(5));
    await toWait(h);
    expect(own).toHaveBeenCalledTimes(1);
    expect(h.text.lastText).toBe("two");

    const fallback = vi.fn();
    const f = makeHarness({ fallbackCommand: fallback });
    f.session.play(waitScript(5));
    await toWait(f);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(f.text.lastText).toBe("two");
  });

  it("is observable through onCommand like any other command", async () => {
    const onCommand = vi.fn();
    const h = makeHarness({ onCommand });
    h.session.play(waitScript(0));
    await toWait(h);
    expect(onCommand).toHaveBeenCalledWith(
      expect.objectContaining({ type: "wait", args: [0] }),
      expect.anything(),
    );
  });
});

describe("DialogueSession — built-in functions", () => {
  it("scripts call the built-in library without installing it; an installed function wins", () => {
    const script: DialogueScript = {
      id: "fns",
      start: "a",
      declare: { hp: 7.6 },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "{r}", expressions: { r: "round(hp)" } },
          ],
        },
      },
    };
    const h = makeHarness();
    h.session.play(script);
    expect(h.text.lastText).toBe("8");

    const custom = makeHarness({ functions: { round: () => 42 } });
    custom.session.play(script);
    expect(custom.text.lastText).toBe("42");
  });

  it("a variable may share a built-in function's name", () => {
    const h = makeHarness();
    expect(() =>
      h.session.play({
        id: "round-var",
        start: "a",
        declare: { round: 1 },
        nodes: {
          a: {
            id: "a",
            steps: [
              {
                kind: "command",
                commands: [{ type: "set", var: "round", value: "round + 1" }],
              },
            ],
          },
        },
      }),
    ).not.toThrow();
  });
});

describe("DialogueSession — replacement markers use the adapter's locale", () => {
  it("plural picks the form for the i18n adapter's locale after interpolation", () => {
    const i18n: I18nAdapter = {
      locale: "pl",
      resolve: (text, values) =>
        (typeof text === "string" ? text : text.fallback).replace(
          /\{(\w+)\}/g,
          (_, k: string) => String(values?.[k]),
        ),
    };
    const h = makeHarness({ i18n });
    h.session.play({
      id: "pl",
      start: "a",
      declare: { n: 3 },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "say",
              text: '[plural value={n} one="% jabłko" few="% jabłka" many="% jabłek"/]',
            },
          ],
        },
      },
    });
    expect(h.text.lastText).toBe("3 jabłka");
  });
});

describe("DialogueSession — default wait with a seconds field", () => {
  it("{ type: 'wait', seconds } holds like args[0] (the compact DSL's `do wait seconds=…`)", async () => {
    const h = makeHarness();
    h.session.play({
      id: "w",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one" },
            { kind: "command", commands: [{ type: "wait", seconds: 0.5 }] },
            { kind: "say", text: "two" },
          ],
        },
      },
    });
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    h.session.update(0.4);
    await flush();
    expect(h.text.lastText).toBe("one");
    h.session.update(0.2);
    await flush();
    expect(h.text.lastText).toBe("two");
  });
});

describe("DialogueSession — a wait's blocking flag", () => {
  it("a game's wait handler with blocking: false is fire-and-forget", async () => {
    let release: (() => void) | undefined;
    const wait = vi.fn(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const h = makeHarness({ commands: { wait } });
    h.session.play({
      id: "nb",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one" },
            {
              kind: "command",
              commands: [{ type: "wait", seconds: 5, blocking: false }],
            },
            { kind: "say", text: "two" },
          ],
        },
      },
    });
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(wait).toHaveBeenCalledTimes(1);
    expect(h.text.lastText).toBe("two");
    release?.();
  });
});

describe("choice presentation clock", () => {
  it("attributes a throwing choice update and stops the update sequence", () => {
    const boundary = new ErrorBoundary(new Logger());
    const { session, choices, chrome } = makeHarness({
      errorBoundary: boundary,
    });
    choices.update.mockImplementation(() => {
      throw new Error("choice animation failed");
    });
    const chromeUpdate = vi.spyOn(chrome, "update");
    expect(() => session.update(0.1)).toThrow("choice animation failed");
    expect(boundary.getCallbackErrors()).toMatchObject([
      { kind: "dialogue choices.update", error: "choice animation failed" },
    ]);
    expect(chromeUpdate).not.toHaveBeenCalled();
  });
  it("rejects invalid time before dispatching any choice update", () => {
    const { session, choices } = makeHarness();
    for (const dt of [NaN, Infinity, -1]) {
      expect(() => session.update(dt)).toThrow(
        /dt must be finite and nonnegative/,
      );
    }
    expect(choices.update).not.toHaveBeenCalled();
  });
  it("ticks choices and freezes them with conversation pause", () => {
    const { session, choices } = makeHarness();
    session.update(0.25);
    expect(choices.update).toHaveBeenLastCalledWith(0.25);
    session.setPaused(true);
    session.update(0.5);
    expect(choices.update).toHaveBeenCalledTimes(1);
    session.setPaused(false);
    session.update(0.1);
    expect(choices.update).toHaveBeenLastCalledWith(0.1);
  });
});

describe("DialogueSession — stable computed text", () => {
  function translated() {
    let locale = "en";
    const i18n: I18nAdapter = {
      get locale() {
        return locale;
      },
      resolve(text, values) {
        const raw = typeof text === "string" ? text : text.fallback;
        return `${locale}:${interpolateDialogueText(raw, values ?? {})}`;
      },
    };
    return {
      i18n,
      switchLocale: () => {
        locale = "it";
      },
    };
  }

  it("keeps a line's computed values when translated and rerolls on a new visit", async () => {
    const random = createRandomService(42);
    const control = createRandomService(42);
    const a = translated();
    const h = makeHarness({ random, i18n: a.i18n });
    const script: DialogueScript = {
      id: "roll",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "Roll {n}", expressions: { n: "random()" } },
            { kind: "goto", target: "a" },
          ],
        },
      },
    };
    const first = control.float();
    h.session.play(script);
    expect(h.text.lastText).toBe(`en:Roll ${first}`);
    a.switchLocale();
    h.session.retranslate();
    h.session.retranslate();
    expect(
      h.text.replaced
        .at(-1)
        ?.text.runs.map((r) => r.text)
        .join(""),
    ).toBe(`it:Roll ${first}`);
    h.text.finishReveal();
    await flush();
    h.session.advance();
    await flush();
    expect(h.text.lastText).toBe(`it:Roll ${control.float()}`);
    h.session.stop();
    h.session.play(script);
    expect(h.text.lastText).toBe(`it:Roll ${control.float()}`);
    expect(random.float()).toBe(control.float());
  });

  it("reuses choice tokens in reasons, translations, selection and confirmation", () => {
    const random = createRandomService(42);
    const control = createRandomService(42);
    const a = translated();
    const onSelectionChanged = vi.fn();
    const onChoiceMade = vi.fn();
    const h = makeHarness({
      random,
      i18n: a.i18n,
      onSelectionChanged,
      onChoiceMade,
    });
    h.session.play({
      id: "choices",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              text: "Prompt {n}",
              expressions: { n: "random()" },
              options: [
                { text: "First {n}", expressions: { n: "random()" } },
                { text: "Second {n}", expressions: { n: "random()" } },
                {
                  text: "Locked {n}",
                  disabledReason: "Need {n}",
                  expressions: { n: "random()" },
                  condition: { kind: "literal", value: false },
                  presentation: "disabled",
                },
              ],
            },
          ],
        },
      },
    });
    const prompt = control.float(),
      first = control.float(),
      second = control.float(),
      locked = control.float();
    expect(h.text.lastText).toBe(`en:Prompt ${prompt}`);
    expect(h.choices.lastLabels).toEqual([
      `en:First ${first}`,
      `en:Second ${second}`,
      `en:Locked ${locked}`,
    ]);
    expect(h.choices.presented.at(-1)?.choices[2]?.disabledReason).toBe(
      `en:Need ${locked}`,
    );
    a.switchLocale();
    h.session.retranslate();
    expect(h.choices.lastLabels).toEqual([
      `it:First ${first}`,
      `it:Second ${second}`,
      `it:Locked ${locked}`,
    ]);
    expect(
      h.text.replaced
        .at(-1)
        ?.text.runs.map((r) => r.text)
        .join(""),
    ).toBe(`it:Prompt ${prompt}`);
    h.session.moveSelection(1);
    expect(onSelectionChanged).toHaveBeenLastCalledWith({
      index: 1,
      text: `it:Second ${second}`,
    });
    h.session.confirm();
    expect(onChoiceMade).toHaveBeenLastCalledWith({
      index: 1,
      text: `it:Second ${second}`,
    });
    expect(random.float()).toBe(control.float());
  });

  it("previews random text and branches without consuming the live random source", () => {
    const random = createRandomService(42);
    const control = createRandomService(42);
    const h = makeHarness({ random });
    h.session.play({
      id: "preview-random",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "Roll {n}", expressions: { n: "random()" } },
            {
              kind: "command",
              commands: [],
              condition: "random() >= 0",
              target: "b",
            },
          ],
        },
        b: {
          id: "b",
          steps: [
            { kind: "detour", target: parseExpr("'c' + string(dice(1))") },
          ],
        },
        c1: {
          id: "c1",
          steps: [
            {
              kind: "say",
              text: "{n}",
              expressions: {
                n: "random_range(1, 6) + random_range_float(0, 1)",
              },
            },
            { kind: "goto", target: parseExpr("'d' + string(dice(1))") },
          ],
        },
        d1: { id: "d1", steps: [{ kind: "say", text: "done" }] },
      },
    });
    control.float(); // The line presented by play().
    const preview = h.session.preview("a");
    expect(preview).toHaveLength(3);
    expect(preview.at(-1)?.text).toBe("done");
    expect(h.session.preview("a")).toEqual(preview);
    expect(random.float()).toBe(control.float());
    h.session.retranslate();
    expect(
      h.text.replaced
        .at(-1)
        ?.text.runs.map((r) => r.text)
        .join(""),
    ).toBe(h.text.lastText);
    expect(random.float()).toBe(control.float());
  });
});
