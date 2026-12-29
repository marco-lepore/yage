import { dialogueTextFallback } from "./i18n.js";
import { createRecord, type RandomService } from "@yagejs/core";
import { describe, expect, it, vi } from "vitest";

import { createScope, evalCondition } from "./expr.js";
import {
  DialogueRunner,
  type LineBefore,
  type ResolvedChoice,
  type RunnerHandlers,
} from "./runner.js";
import {
  MemoryVariableStorage,
  cells,
  compose,
  createStoreStorage,
} from "./vars.js";
import type {
  ChoiceStep,
  Command,
  CommandContext,
  DialogueFunction,
  DialogueScript,
  LoadedScript,
  LoadedSpeaker,
  SayStep,
  VariableStorage,
  VarMap,
  VarValue,
} from "./types.js";

/**
 * Build a runner the way the session does, but directly (these are low-level
 * runner tests that bypass loadScript / validation). Declared defaults seed
 * into an in-memory store (host `storage`, when given, takes precedence — it's
 * composed first, mirroring `session.play`).
 */
function makeRunner(
  script: DialogueScript,
  handlers: RunnerHandlers,
  opts: {
    storage?: VariableStorage;
    functions?: Readonly<Record<string, DialogueFunction>>;
    onError?: (message: string, error: unknown) => void;
    random?: RandomService;
  } = {},
): DialogueRunner {
  const memory = new MemoryVariableStorage();
  const storage = opts.storage ? compose(opts.storage, memory) : memory;
  for (const [name, value] of Object.entries(script.declare ?? {})) {
    if (!storage.has(name)) storage.set(name, value);
  }
  return new DialogueRunner(
    asLoaded(script),
    {
      storage,
      functions: opts.functions ?? {},
      onError: opts.onError,
      random: opts.random,
    },
    handlers,
  );
}

/** Stamp speaker ids from their map key — the loader normalization the runner
 *  relies on, without the rest of `loadScript`'s validation (these tests feed
 *  the runner hand-built scripts directly). */
function asLoaded(script: DialogueScript): LoadedScript {
  if (!script.speakers) return script as LoadedScript;
  const speakers: Record<string, LoadedSpeaker> = {};
  for (const [key, def] of Object.entries(script.speakers)) {
    speakers[key] = { ...def, id: key };
  }
  return { ...script, speakers };
}

/**
 * Records everything the runner surfaces so a test can assert the exact
 * sequence of lines/choices/commands/end the state machine produced.
 */
interface Recorder {
  readonly handlers: RunnerHandlers;
  readonly says: SayStep[];
  readonly choiceSets: {
    step: ChoiceStep;
    choices: readonly ResolvedChoice[];
    lineBefore: LineBefore | undefined;
  }[];
  readonly commands: { command: Command; ctx: CommandContext }[];
  ended: number;
}

function makeRecorder(
  onCommand?: (command: Command, ctx: CommandContext) => void | Promise<void>,
): Recorder {
  const says: SayStep[] = [];
  const choiceSets: Recorder["choiceSets"] = [];
  const commands: { command: Command; ctx: CommandContext }[] = [];
  const rec: Recorder = {
    says,
    choiceSets,
    commands,
    ended: 0,
    handlers: {
      onSay: (step) => void says.push(step),
      onChoice: (step, choices, _speaker, lineBefore) =>
        void choiceSets.push({ step, choices, lineBefore }),
      onCommand: (command, ctx) => {
        commands.push({ command, ctx });
        return onCommand?.(command, ctx);
      },
      onEnd: () => void (rec.ended += 1),
    },
  };
  return rec;
}

/** Convenience: text of every say line surfaced, in order. */
function lineTexts(rec: Recorder): string[] {
  return rec.says.map((s) => dialogueTextFallback(s.text));
}

/**
 * The runner's `run()` loop is async (it may `await` blocking commands), so the
 * continuation that walks past a non-`say` step — `goto`, `command`, `set`, a
 * skipped/empty `choice` — lands on the microtask queue rather than running
 * synchronously inside `start()`/`advance()`. Drain a few microtask turns so a
 * test can assert the settled state. (Pure `say→say` flows settle synchronously
 * and don't need this.)
 */
async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe("DialogueRunner — linear flow", () => {
  it("walks say steps one advance at a time, then ends off the end", () => {
    const script: DialogueScript = {
      id: "linear",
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
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);

    runner.start();
    expect(lineTexts(rec)).toEqual(["one"]);
    expect(rec.ended).toBe(0);

    runner.advance();
    expect(lineTexts(rec)).toEqual(["one", "two"]);

    runner.advance(); // off the end of node "a" → end
    expect(rec.ended).toBe(1);
    expect(runner.isEnded()).toBe(true);
  });

  it("start() is idempotent — a second call does not re-emit the first line", () => {
    const script: DialogueScript = {
      id: "idem",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "hi" }] } },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    runner.start();
    expect(lineTexts(rec)).toEqual(["hi"]);
  });

  it("advance() is a no-op when not on a say line", () => {
    const script: DialogueScript = {
      id: "noop",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "hi" }] } },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    // Before start(): idle, advance ignored.
    runner.advance();
    expect(lineTexts(rec)).toEqual([]);
    runner.start();
    runner.advance(); // ends
    runner.advance(); // already ended → ignored, no extra onEnd
    expect(rec.ended).toBe(1);
  });

  it("an explicit `end` step ends immediately and skips later steps", () => {
    const script: DialogueScript = {
      id: "explicit-end",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one" },
            { kind: "end" },
            { kind: "say", text: "never" },
          ],
        },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    runner.advance(); // steps onto `end`
    expect(rec.ended).toBe(1);
    expect(lineTexts(rec)).toEqual(["one"]);
  });
});

describe("DialogueRunner — goto and branching", () => {
  it("follows a goto step to another node", async () => {
    const script: DialogueScript = {
      id: "goto",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "a1" },
            { kind: "goto", target: "b" },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "b1" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    expect(runner.getNodeId()).toBe("a");
    runner.advance(); // a1 → goto b → b1
    await flush();
    expect(lineTexts(rec)).toEqual(["a1", "b1"]);
    expect(runner.getNodeId()).toBe("b");
    expect(runner.getStepIndex()).toBe(0);
  });

  it("a conditional command step jumps only when its condition holds", async () => {
    const make = async (gate: boolean): Promise<Recorder> => {
      const script: DialogueScript = {
        id: "cond-jump",
        start: "a",
        declare: { gate },
        nodes: {
          a: {
            id: "a",
            steps: [
              { kind: "command", commands: [], condition: "gate", target: "b" },
              { kind: "say", text: "fellthrough" },
            ],
          },
          b: { id: "b", steps: [{ kind: "say", text: "jumped" }] },
        },
      };
      const rec = makeRecorder();
      makeRunner(script, rec.handlers).start();
      await flush();
      return rec;
    };
    expect(lineTexts(await make(true))).toEqual(["jumped"]);
    expect(lineTexts(await make(false))).toEqual(["fellthrough"]);
  });
});

describe("DialogueRunner — set / vars", () => {
  it("`set` commands mutate vars and feed later conditions", async () => {
    const script: DialogueScript = {
      id: "set",
      start: "a",
      declare: { flag: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [{ type: "set", var: "flag", value: true }],
            },
            { kind: "command", commands: [], condition: "flag", target: "b" },
            { kind: "say", text: "no" },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "yes" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    expect(lineTexts(rec)).toEqual(["yes"]);
    expect(runner.getVars().flag).toBe(true);
    // `set` is built-in: never surfaced to the host as a command.
    expect(rec.commands).toHaveLength(0);
  });

  it("seeds vars from the script and exposes them via getVars", () => {
    const script: DialogueScript = {
      id: "seed",
      start: "a",
      declare: { score: 3 },
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "x" }] } },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    expect(runner.getVars().score).toBe(3);
    // Mutating the script's declares after construction must not leak in (copied).
    (script.declare as VarMap).score = 99;
    expect(runner.getVars().score).toBe(3);
  });

  it("evaluates an arithmetic `set` value (the `gold - 50` landmine)", async () => {
    const script: DialogueScript = {
      id: "set-expr",
      start: "a",
      declare: { gold: 100 },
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
            { kind: "say", text: "x" },
          ],
        },
      },
    };
    const runner = makeRunner(script, makeRecorder().handlers);
    runner.start();
    await flush();
    expect(runner.getVars().gold).toBe(50);
  });
});

describe("DialogueRunner — storage + functions", () => {
  it("reads a cells getter live in a condition (granted mid-conversation)", async () => {
    let hasKey = false;
    const script: DialogueScript = {
      id: "ext-cond",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [], condition: "hasKey", target: "b" },
            { kind: "say", text: "no-key" },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "has-key" }] },
      },
    };
    // The cell sees the value flip BEFORE the runner evaluates the gate.
    hasKey = true;
    const rec = makeRecorder();
    makeRunner(script, rec.handlers, {
      storage: cells({ hasKey: () => hasKey }),
    }).start();
    await flush();
    expect(lineTexts(rec)).toEqual(["has-key"]);
  });

  it("evaluates a function call in a condition (has_item)", async () => {
    const inventory = new Set<string>();
    const script: DialogueScript = {
      id: "fn-cond",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [],
              condition: {
                kind: "call",
                fn: "has_item",
                args: [{ kind: "literal", value: "key" }],
              },
              target: "has",
            },
            { kind: "say", text: "no-key" },
          ],
        },
        has: { id: "has", steps: [{ kind: "say", text: "has-key" }] },
      },
    };
    inventory.add("key");
    const rec = makeRecorder();
    makeRunner(script, rec.handlers, {
      functions: { has_item: (id) => inventory.has(String(id)) },
    }).start();
    await flush();
    expect(lineTexts(rec)).toEqual(["has-key"]);
  });

  it("ctx.setVar writes a var that a later condition reads (skill check)", async () => {
    const rec = makeRecorder((cmd, ctx) => {
      if (cmd.type === "skill-check") ctx.setVar("passed", true);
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
              commands: [{ type: "skill-check", blocking: true }],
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
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    expect(lineTexts(rec)).toEqual(["win"]);
    expect(runner.getVars().passed).toBe(true);
  });

  it("getVars materializes the storage (cells + locals)", async () => {
    const script: DialogueScript = {
      id: "view",
      start: "a",
      declare: { greeted: true },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [{ type: "set", var: "greeted", value: false }],
            },
          ],
        },
      },
    };
    const runner = makeRunner(script, makeRecorder().handlers, {
      storage: cells({ gold: () => 42 }),
    });
    runner.start();
    await flush();
    expect(runner.getVars()).toEqual({ gold: 42, greeted: false });
  });

  it("a `set` to a read-only cell is reported via onError, not thrown (no wedge)", async () => {
    const script: DialogueScript = {
      id: "ro-set",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "x" }] } },
    };
    // `hp` is bound as a read-only cell (a getter with no setter), so the write
    // throws inside storage. validatePlay can't catch it (a read-only cell lives
    // in storage, not functions), so the runner catches it, reports via onError,
    // and keeps going — the batch resolves rather than rejecting and wedging the
    // async run()/choose() chain.
    const errors: string[] = [];
    const runner = makeRunner(script, makeRecorder().handlers, {
      storage: cells({ hp: () => 10 }),
      onError: (msg) => errors.push(msg),
    });
    await expect(
      runner.runCommands([{ type: "set", var: "hp", value: 5 }]),
    ).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/read-only/);
  });

  it("keeps writing through a store leaf across a reset, and notifies it (#170)", async () => {
    const flags = createRecord<Record<string, VarValue>>({
      default: () => ({ metMira: false }),
    });
    const notified = vi.fn();
    flags.subscribe(notified);

    const script: DialogueScript = {
      id: "store-vars",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [{ type: "set", var: "metMira", value: true }],
            },
          ],
        },
      },
    };
    const play = async (): Promise<void> => {
      const runner = makeRunner(script, makeRecorder().handlers, {
        storage: createStoreStorage(flags),
      });
      runner.start();
      await flush();
    };

    await play();
    expect(flags.get().metMira).toBe(true);
    expect(notified).toHaveBeenCalledTimes(1);

    // A save-load / new-game swaps the leaf's internal object. A storage that
    // captured the old snapshot would keep writing to the orphan from here on.
    flags.reset();
    expect(flags.get().metMira).toBe(false);

    await play();
    expect(flags.get().metMira).toBe(true);
    expect(notified).toHaveBeenCalledTimes(3); // write, reset, write
  });
});

describe("DialogueRunner — choices", () => {
  const choiceScript = (): DialogueScript => ({
    id: "choices",
    start: "a",
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "choice",
            text: "pick",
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
  });

  it("presents reachable choices and branches on the chosen option's target", async () => {
    const rec = makeRecorder();
    const runner = makeRunner(choiceScript(), rec.handlers);
    runner.start();
    expect(rec.choiceSets).toHaveLength(1);
    expect(rec.choiceSets[0]!.choices.map((c) => c.option.text)).toEqual([
      "left",
      "right",
    ]);

    await runner.choose(1);
    expect(lineTexts(rec)).toEqual(["went-right"]);
    expect(runner.getNodeId()).toBe("R");
  });

  it("an option with no target just continues to the next step in the node", async () => {
    const script: DialogueScript = {
      id: "choice-continue",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "choice", options: [{ text: "ok" }] },
            { kind: "say", text: "after" },
          ],
        },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await runner.choose(0);
    expect(lineTexts(rec)).toEqual(["after"]);
  });

  it("filters out options whose condition fails (by original index)", async () => {
    const script: DialogueScript = {
      id: "cond-choice",
      start: "a",
      declare: { hasKey: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                { text: "locked", target: "L", condition: "hasKey" },
                { text: "open", target: "O" },
              ],
            },
          ],
        },
        L: { id: "L", steps: [{ kind: "say", text: "locked-line" }] },
        O: { id: "O", steps: [{ kind: "say", text: "open-line" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    const presented = rec.choiceSets[0]!.choices;
    expect(presented.map((c) => c.option.text)).toEqual(["open"]);
    // The surviving option keeps its ORIGINAL index (1), not its display slot.
    expect(presented[0]!.index).toBe(1);

    // choose() ignores a disabled original index.
    await runner.choose(0); // "locked" is condition-disabled
    expect(lineTexts(rec)).toEqual([]); // still choosing, nothing branched

    await runner.choose(1);
    expect(lineTexts(rec)).toEqual(["open-line"]);
  });

  it("skips a choice step entirely when no option is reachable", async () => {
    const script: DialogueScript = {
      id: "no-options",
      start: "a",
      declare: { ok: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "choice", options: [{ text: "x", condition: "ok" }] },
            { kind: "say", text: "fallthrough" },
          ],
        },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    expect(rec.choiceSets).toHaveLength(0);
    expect(lineTexts(rec)).toEqual(["fallthrough"]);
  });

  it("choose() is a no-op outside the choosing state and ignores bad indices", async () => {
    const rec = makeRecorder();
    const runner = makeRunner(choiceScript(), rec.handlers);
    // Before start: no-op.
    await runner.choose(0);
    expect(lineTexts(rec)).toEqual([]);
    runner.start();
    await runner.choose(99); // out of range
    expect(lineTexts(rec)).toEqual([]);
    expect(runner.getNodeId()).toBe("a");
  });
});

describe("DialogueRunner — `once` choices", () => {
  it("hides an option after it has been picked (tracked via chosenOnce)", async () => {
    // Loop back to the hub so the choice is re-presented after the first pick.
    const script: DialogueScript = {
      id: "once",
      start: "hub",
      nodes: {
        hub: {
          id: "hub",
          steps: [
            {
              kind: "choice",
              options: [
                { text: "ask-once", target: "answer", once: true },
                { text: "leave", target: "end" },
              ],
            },
          ],
        },
        answer: { id: "answer", steps: [{ kind: "goto", target: "hub" }] },
        end: { id: "end", steps: [{ kind: "end" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    expect(rec.choiceSets[0]!.choices.map((c) => c.option.text)).toEqual([
      "ask-once",
      "leave",
    ]);
    expect(runner.getChosenOnce().size).toBe(0);

    await runner.choose(0); // pick the once option → loops back to hub
    expect(runner.getChosenOnce().size).toBe(1);
    // Re-presented choice now omits the consumed once option.
    expect(rec.choiceSets[1]!.choices.map((c) => c.option.text)).toEqual([
      "leave",
    ]);
  });
});

describe("DialogueRunner — disabled choices (presentation)", () => {
  const disabledScript = (): DialogueScript => ({
    id: "disabled",
    start: "a",
    declare: { hasKey: false },
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "choice",
            options: [
              {
                text: "locked",
                target: "L",
                condition: "hasKey",
                presentation: "disabled",
                disabledReason: "Need a key",
              },
              { text: "open", target: "O" },
            ],
          },
        ],
      },
      L: { id: "L", steps: [{ kind: "say", text: "locked-line" }] },
      O: { id: "O", steps: [{ kind: "say", text: "open-line" }] },
    },
  });

  it("returns a condition-failed `disabled` option as a visible-but-disabled row", () => {
    const rec = makeRecorder();
    const runner = makeRunner(disabledScript(), rec.handlers);
    runner.start();
    const presented = rec.choiceSets[0]!.choices;
    // Both rows are returned (disabled one kept), preserving original indices.
    expect(presented.map((c) => c.option.text)).toEqual(["locked", "open"]);
    expect(presented[0]).toMatchObject({ index: 0, disabled: true });
    expect(presented[1]!.index).toBe(1);
    expect(presented[1]!.disabled).toBeUndefined();
  });

  it("still hides a default (presentation omitted) condition-failed option", () => {
    const script: DialogueScript = {
      id: "mixed",
      start: "a",
      declare: { hasKey: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                { text: "hidden-locked", target: "L", condition: "hasKey" },
                {
                  text: "shown-locked",
                  target: "L",
                  condition: "hasKey",
                  presentation: "disabled",
                },
                { text: "open", target: "O" },
              ],
            },
          ],
        },
        L: { id: "L", steps: [{ kind: "say", text: "l" }] },
        O: { id: "O", steps: [{ kind: "say", text: "o" }] },
      },
    };
    const rec = makeRecorder();
    makeRunner(script, rec.handlers).start();
    const presented = rec.choiceSets[0]!.choices;
    // The default-hidden one is filtered; the disabled one is kept; open enabled.
    expect(presented.map((c) => c.option.text)).toEqual([
      "shown-locked",
      "open",
    ]);
    expect(presented[0]).toMatchObject({ index: 1, disabled: true });
  });

  it("choose() refuses a disabled row but accepts an enabled one", async () => {
    const rec = makeRecorder();
    const runner = makeRunner(disabledScript(), rec.handlers);
    runner.start();
    await runner.choose(0); // "locked" is disabled — refused
    expect(lineTexts(rec)).toEqual([]); // still choosing, nothing branched
    await runner.choose(1);
    expect(lineTexts(rec)).toEqual(["open-line"]);
  });

  it("skips a step whose only options are disabled (no soft-lock)", async () => {
    const script: DialogueScript = {
      id: "all-disabled",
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
                  condition: "ok",
                  presentation: "disabled",
                  disabledReason: "nope",
                },
              ],
            },
            { kind: "say", text: "fallthrough" },
          ],
        },
      },
    };
    const rec = makeRecorder();
    makeRunner(script, rec.handlers).start();
    await flush();
    expect(rec.choiceSets).toHaveLength(0); // never presented — zero enabled
    expect(lineTexts(rec)).toEqual(["fallthrough"]);
  });

  it("keeps a spent `once` option hidden even when its presentation is disabled", async () => {
    const script: DialogueScript = {
      id: "once-disabled",
      start: "hub",
      nodes: {
        hub: {
          id: "hub",
          steps: [
            {
              kind: "choice",
              options: [
                {
                  text: "ask-once",
                  target: "answer",
                  once: true,
                  presentation: "disabled",
                },
                { text: "leave", target: "end" },
              ],
            },
          ],
        },
        answer: { id: "answer", steps: [{ kind: "goto", target: "hub" }] },
        end: { id: "end", steps: [{ kind: "end" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    expect(rec.choiceSets[0]!.choices.map((c) => c.option.text)).toEqual([
      "ask-once",
      "leave",
    ]);

    await runner.choose(0); // spend the once option → loop back to hub
    // Re-presented: the once option is HIDDEN (not a disabled row) — `once`
    // governs over `presentation`.
    expect(rec.choiceSets[1]!.choices.map((c) => c.option.text)).toEqual([
      "leave",
    ]);
    expect(rec.choiceSets[1]!.choices[0]!.disabled).toBeUndefined();
  });
});

describe("DialogueRunner — command surfacing", () => {
  it("surfaces non-builtin commands to onCommand with the run mode", async () => {
    const script: DialogueScript = {
      id: "cmd",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "give-item", id: "key" }] },
            { kind: "say", text: "done" },
          ],
        },
      },
    };
    const rec = makeRecorder();
    makeRunner(script, rec.handlers).start();
    await flush();
    expect(rec.commands).toHaveLength(1);
    expect(rec.commands[0]!.command.type).toBe("give-item");
    expect(rec.commands[0]!.ctx.mode).toBe("play");
    expect(lineTexts(rec)).toEqual(["done"]);
  });

  it("waits for a blocking async command before continuing", async () => {
    let resolveCmd!: () => void;
    const gate = new Promise<void>((r) => (resolveCmd = r));
    const rec = makeRecorder((cmd) => (cmd.type === "wait" ? gate : undefined));
    const script: DialogueScript = {
      id: "blocking",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "wait", blocking: true }] },
            { kind: "say", text: "after-wait" },
          ],
        },
      },
    };
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    // The blocking command is in flight — the next line has NOT surfaced yet.
    expect(lineTexts(rec)).toEqual([]);
    resolveCmd();
    await gate;
    await flush(); // let the awaited continuation run
    expect(lineTexts(rec)).toEqual(["after-wait"]);
  });

  it("does NOT wait for a non-blocking async command (fire-and-forget)", async () => {
    let resolveCmd!: () => void;
    const gate = new Promise<void>((r) => (resolveCmd = r));
    const rec = makeRecorder((cmd) => (cmd.type === "fx" ? gate : undefined));
    const script: DialogueScript = {
      id: "nonblocking",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "fx" }] }, // no `blocking`
            { kind: "say", text: "immediately" },
          ],
        },
      },
    };
    makeRunner(script, rec.handlers).start();
    await flush();
    // Continued past the pending promise straight away.
    expect(lineTexts(rec)).toEqual(["immediately"]);
    resolveCmd();
    await gate;
  });

  it("reports a rejected blocking command and continues the conversation", async () => {
    const onError = vi.fn();
    const error = new Error("nope");
    const rec = makeRecorder((cmd) => {
      if (cmd.type === "boom") return Promise.reject(error);
      return undefined;
    });
    const script: DialogueScript = {
      id: "throwing",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "command", commands: [{ type: "boom", blocking: true }] },
            { kind: "say", text: "survived" },
          ],
        },
      },
    };
    const runner = makeRunner(script, rec.handlers, { onError });
    runner.start();
    // Let the rejected blocking promise settle and the continuation run.
    await flush();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      'command "boom" threw: nope',
      error,
    );
    expect(onError.mock.calls[0]?.[1]).toBe(error);
    expect(lineTexts(rec)).toEqual(["survived"]);
    expect(runner.isEnded()).toBe(false);
  });

  it("fires an option's commands before branching, in skip-aware mode", async () => {
    const rec = makeRecorder();
    const script: DialogueScript = {
      id: "choice-cmd",
      start: "a",
      declare: { took: false },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                {
                  text: "take",
                  target: "b",
                  commands: [
                    { type: "set", var: "took", value: true },
                    { type: "play-sfx", id: "ding" },
                  ],
                },
              ],
            },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "next" }] },
      },
    };
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await runner.choose(0);
    // The non-builtin command surfaced; `set` applied; branch happened.
    expect(rec.commands.map((c) => c.command.type)).toEqual(["play-sfx"]);
    expect(runner.getVars().took).toBe(true);
    expect(lineTexts(rec)).toEqual(["next"]);
  });

  it("runCommands() runs a batch (set + surfaced) without changing wait-state", async () => {
    const rec = makeRecorder();
    const script: DialogueScript = {
      id: "runcommands",
      start: "a",
      declare: { k: 0 },
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "line" }] } },
    };
    const runner = makeRunner(script, rec.handlers);
    runner.start(); // now in `saying`
    await runner.runCommands([
      { type: "set", var: "k", value: 5 },
      { type: "emit", id: "evt" },
    ]);
    expect(runner.getVars().k).toBe(5);
    expect(rec.commands.map((c) => c.command.type)).toEqual(["emit"]);
    // Still on the line — advance still works.
    runner.advance();
    expect(runner.isEnded()).toBe(true);
  });
});

describe("DialogueRunner — the line before a choice", () => {
  const script = (passedOver: boolean): DialogueScript => ({
    id: "before",
    start: "a",
    speakers: { mae: { name: "Mae" } },
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "say", text: "one" },
          { kind: "say", speaker: "mae", text: "two" },
          // Nothing selectable: the runner passes over it.
          ...(passedOver
            ? [
                {
                  kind: "choice" as const,
                  options: [{ text: "never", condition: "false" }],
                },
              ]
            : []),
          { kind: "choice", options: [{ text: "ok" }] },
          { kind: "choice", options: [{ text: "again" }] },
        ],
      },
    },
  });

  it("onChoice gets the say reached right before it, shown or skipped", async () => {
    for (const mode of ["play", "skip"] as const) {
      const rec = makeRecorder();
      const runner = makeRunner(script(false), rec.handlers);
      runner.start(); // "one"
      if (mode === "play") {
        runner.advance(); // "two"
        runner.advance();
      } else {
        await runner.skip(); // passes over "two"
      }
      await flush();
      expect(rec.choiceSets).toHaveLength(1);
      const before = rec.choiceSets[0]!.lineBefore;
      expect(before?.step.text).toBe("two");
      expect(before?.speaker?.name).toBe("Mae");
    }
  });

  it("is undefined after another choice, shown or passed over", async () => {
    const rec = makeRecorder();
    const runner = makeRunner(script(true), rec.handlers);
    runner.start();
    runner.advance();
    runner.advance(); // passes over "never", stops at "ok"
    await flush();
    expect(rec.choiceSets[0]!.step.options[0]!.text).toBe("ok");
    expect(rec.choiceSets[0]!.lineBefore).toBeUndefined();
    await runner.choose(0);
    await flush();
    expect(rec.choiceSets[1]!.step.options[0]!.text).toBe("again");
    expect(rec.choiceSets[1]!.lineBefore).toBeUndefined();
  });
});

describe("DialogueRunner — skip / fast-forward", () => {
  it("runs intervening commands at show-time and stops at the next choice", async () => {
    const rec = makeRecorder();
    const script: DialogueScript = {
      id: "skip",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "one" },
            // "two" is skipped; the runner fires its (world-reconstruction)
            // command itself during the fast-forward, in skip mode.
            { kind: "say", text: "two", commands: [{ type: "fx" }] },
            {
              kind: "choice",
              options: [{ text: "ok", target: "b" }],
            },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "b1" }] },
      },
    };
    const runner = makeRunner(script, rec.handlers);
    runner.start(); // shows "one"
    await runner.skip();
    // Skipped past "two" and stopped at the choice; no further say lines shown.
    expect(lineTexts(rec)).toEqual(["one"]);
    expect(rec.choiceSets).toHaveLength(1);
    // The skipped line's command fired during the fast-forward (skip mode).
    const fx = rec.commands.find((c) => c.command.type === "fx");
    expect(fx?.ctx.mode).toBe("skip");
  });

  it("skip() to the end fires onEnd", async () => {
    const rec = makeRecorder();
    const script: DialogueScript = {
      id: "skip-end",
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
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await runner.skip();
    expect(runner.isEnded()).toBe(true);
    expect(rec.ended).toBe(1);
  });

  it("skip() is a no-op when not on a say line", async () => {
    const rec = makeRecorder();
    const script: DialogueScript = {
      id: "skip-noop",
      start: "a",
      nodes: { a: { id: "a", steps: [{ kind: "say", text: "x" }] } },
    };
    const runner = makeRunner(script, rec.handlers);
    await runner.skip(); // idle → no-op
    expect(lineTexts(rec)).toEqual([]);
  });
});

describe("DialogueRunner — speaker resolution", () => {
  it("resolves a say step's speaker from the script's speakers table", () => {
    const npc = { name: "Witch", color: 0xff00ff };
    const seen: (LoadedSpeaker | undefined)[] = [];
    const script: DialogueScript = {
      id: "speakers",
      start: "a",
      speakers: { npc },
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", speaker: "npc", text: "hi" },
            { kind: "say", text: "narrator" },
          ],
        },
      },
    };
    const runner = makeRunner(script, {
      onSay: (_step, speaker) => void seen.push(speaker),
      onChoice: () => {},
      onCommand: () => {},
      onEnd: () => {},
    });
    runner.start();
    runner.advance();
    expect(seen[0]).toEqual({ id: "npc", name: "Witch", color: 0xff00ff });
    expect(seen[1]).toBeUndefined();
  });
});

describe("evalCondition", () => {
  const vars: VarMap = { n: 5, flag: true, name: "x", zero: 0 };
  const scope = createScope(new MemoryVariableStorage(vars), {
    half: (v) => Number(v) / 2,
  });

  it("string key → truthy check", () => {
    expect(evalCondition("flag", scope)).toBe(true);
    expect(evalCondition("zero", scope)).toBe(false);
    expect(evalCondition("missing", scope)).toBe(false);
  });

  it("atomic comparison operators", () => {
    expect(evalCondition({ var: "n", op: "==", value: 5 }, scope)).toBe(true);
    expect(evalCondition({ var: "n", op: "!=", value: 4 }, scope)).toBe(true);
    expect(evalCondition({ var: "n", op: ">", value: 4 }, scope)).toBe(true);
    expect(evalCondition({ var: "n", op: ">=", value: 5 }, scope)).toBe(true);
    expect(evalCondition({ var: "n", op: "<", value: 6 }, scope)).toBe(true);
    expect(evalCondition({ var: "n", op: "<=", value: 5 }, scope)).toBe(true);
    expect(
      evalCondition({ var: "flag", op: "truthy", value: null }, scope),
    ).toBe(true);
    expect(
      evalCondition({ var: "zero", op: "falsy", value: null }, scope),
    ).toBe(true);
  });

  it("expression trees — logic, grouping, word forms, function calls", () => {
    // (n >= 5) and not flagFalse  → true
    expect(
      evalCondition(
        {
          kind: "binary",
          op: "and",
          left: {
            kind: "group",
            expr: {
              kind: "binary",
              op: "gte",
              left: { kind: "varRef", name: "n" },
              right: { kind: "literal", value: 5 },
            },
          },
          right: {
            kind: "unary",
            op: "not",
            operand: { kind: "varRef", name: "zero" },
          },
        },
        scope,
      ),
    ).toBe(true);
    // half(n) == 2.5
    expect(
      evalCondition(
        {
          kind: "binary",
          op: "==",
          left: {
            kind: "call",
            fn: "half",
            args: [{ kind: "varRef", name: "n" }],
          },
          right: { kind: "literal", value: 2.5 },
        },
        scope,
      ),
    ).toBe(true);
  });

  it("predicate function receives a materialized snapshot", () => {
    const fn = vi.fn((v: VarMap) => v.n === 5);
    expect(evalCondition(fn, scope)).toBe(true);
    expect(fn).toHaveBeenCalledOnce();
  });
});

describe("DialogueRunner — a synchronously-throwing command handler", () => {
  it("reports args that fail to evaluate and skips that command", async () => {
    const script: DialogueScript = {
      id: "arg-throw",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [
                {
                  type: "give",
                  args: [{ kind: "call", fn: "count_items", args: [] }],
                },
                { type: "after" },
              ],
            },
            { kind: "say", text: "next" },
          ],
        },
      },
    };
    const onError = vi.fn();
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers, {
      onError,
      functions: {
        count_items: () => {
          throw new Error("inventory offline");
        },
      },
    });
    runner.start();
    await flush();
    expect(rec.commands.map((c) => c.command.type)).toEqual(["after"]);
    expect(lineTexts(rec)).toEqual(["next"]);
    expect(onError).toHaveBeenCalledWith(
      'ignored "give": its arguments failed to evaluate: inventory offline',
      expect.any(Error),
    );
  });

  it("does not wedge a chosen option's command path", async () => {
    const script: DialogueScript = {
      id: "sync-throw-choice",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "choice",
              options: [
                { text: "go", commands: [{ type: "boom" }], target: "b" },
              ],
            },
          ],
        },
        b: { id: "b", steps: [{ kind: "say", text: "after-boom" }] },
      },
    };
    const rec = makeRecorder((cmd) => {
      if (cmd.type === "boom") throw new Error("handler exploded");
    });
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    await runner.choose(0);
    await flush();
    // Without the sync-path protection the rejection stranded the runner in
    // `awaiting-command` forever; the branch must still be taken.
    expect(lineTexts(rec)).toEqual(["after-boom"]);
  });

  it("reports a synchronous throw and still runs later commands", async () => {
    const script: DialogueScript = {
      id: "sync-throw-step",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [
                { type: "boom", blocking: true },
                { type: "after-boom-cmd" },
              ],
            },
            { kind: "say", text: "alive" },
          ],
        },
      },
    };
    const error = new Error("handler exploded");
    const onError = vi.fn();
    const rec = makeRecorder((cmd) => {
      if (cmd.type === "boom") throw error;
    });
    makeRunner(script, rec.handlers, { onError }).start();
    await flush();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      'command "boom" threw: handler exploded',
      error,
    );
    expect(rec.commands.map((c) => c.command.type)).toEqual([
      "boom",
      "after-boom-cmd",
    ]);
    expect(lineTexts(rec)).toEqual(["alive"]);
  });
});

describe("DialogueRunner — start node", () => {
  const script: DialogueScript = {
    id: "entries",
    start: "a",
    nodes: {
      a: { id: "a", steps: [{ kind: "say", text: "from a" }] },
      b: { id: "b", steps: [{ kind: "say", text: "from b" }] },
    },
  };

  it("starts at the script's start node by default", () => {
    const rec = makeRecorder();
    makeRunner(script, rec.handlers).start();
    expect(lineTexts(rec)).toEqual(["from a"]);
  });

  it("start(nodeId) begins at another node", () => {
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start("b");
    expect(lineTexts(rec)).toEqual(["from b"]);
    expect(runner.getNodeId()).toBe("b");
  });

  it("start(nodeId) throws on an unknown node", () => {
    const rec = makeRecorder();
    expect(() => makeRunner(script, rec.handlers).start("nope")).toThrow(
      /start node "nope" does not exist/,
    );
  });
});

describe("DialogueRunner — computed goto / detour targets", () => {
  const computed = (to: string): DialogueScript => ({
    id: "computed",
    start: "a",
    declare: { to },
    nodes: {
      a: {
        id: "a",
        steps: [
          { kind: "detour", target: { kind: "varRef", name: "to" } },
          { kind: "goto", target: { kind: "varRef", name: "to" } },
        ],
      },
      b: { id: "b", steps: [{ kind: "say", text: "in b" }] },
    },
  });

  it("evaluates the expression when the step runs and follows it", async () => {
    const rec = makeRecorder();
    const runner = makeRunner(computed("b"), rec.handlers);
    runner.start();
    await flush();
    runner.advance(); // detour returns into a; the goto enters b again
    await flush();
    expect(lineTexts(rec)).toEqual(["in b", "in b"]);
  });

  it("a value naming no node is reported and ends the conversation", async () => {
    const onError = vi.fn();
    const rec = makeRecorder();
    const runner = makeRunner(computed("nowhere"), rec.handlers, { onError });
    runner.start();
    await flush();
    expect(rec.ended).toBe(1);
    expect(lineTexts(rec)).toEqual([]);
    expect(onError).toHaveBeenCalledWith(
      expect.stringMatching(
        /jump target "nowhere" is not a node of "computed"/,
      ),
      undefined,
    );
  });
});

describe("DialogueRunner — detour and return", () => {
  it("runs the detoured node, then continues after the detour", async () => {
    const script: DialogueScript = {
      id: "detour",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "say", text: "before" },
            { kind: "detour", target: "side" },
            { kind: "say", text: "after" },
          ],
        },
        side: { id: "side", steps: [{ kind: "say", text: "aside" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    runner.advance();
    await flush();
    expect(lineTexts(rec)).toEqual(["before", "aside"]);
    expect(runner.getReturnStack()).toEqual([{ nodeId: "a", stepIndex: 2 }]);
    runner.advance(); // run off the end of `side` → back to `a`
    await flush();
    expect(lineTexts(rec)).toEqual(["before", "aside", "after"]);
    expect(runner.getReturnStack()).toEqual([]);
    runner.advance();
    await flush();
    expect(rec.ended).toBe(1);
  });

  it("a return step leaves the detoured node early; nested detours unwind in order", async () => {
    const script: DialogueScript = {
      id: "nested",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "detour", target: "b" },
            { kind: "say", text: "a2" },
          ],
        },
        b: {
          id: "b",
          steps: [
            { kind: "detour", target: "c" },
            { kind: "say", text: "b2" },
            { kind: "return" },
            { kind: "say", text: "never" },
          ],
        },
        c: { id: "c", steps: [{ kind: "say", text: "c1" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    runner.advance();
    await flush();
    runner.advance();
    await flush();
    expect(lineTexts(rec)).toEqual(["c1", "b2", "a2"]);
  });

  it("a goto inside a detour keeps the pending return", async () => {
    const script: DialogueScript = {
      id: "goto-in-detour",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "detour", target: "b" },
            { kind: "say", text: "back in a" },
          ],
        },
        b: { id: "b", steps: [{ kind: "goto", target: "c" }] },
        c: { id: "c", steps: [{ kind: "say", text: "c" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    runner.advance();
    await flush();
    expect(lineTexts(rec)).toEqual(["c", "back in a"]);
  });

  it("an end step inside a detour ends the whole conversation", async () => {
    const script: DialogueScript = {
      id: "end-in-detour",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "detour", target: "b" },
            { kind: "say", text: "never" },
          ],
        },
        b: { id: "b", steps: [{ kind: "end" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    expect(rec.ended).toBe(1);
    expect(lineTexts(rec)).toEqual([]);
    expect(runner.getReturnStack()).toEqual([]);
  });

  it("a return with no detour pending ends the conversation", async () => {
    const script: DialogueScript = {
      id: "bare-return",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [{ kind: "return" }, { kind: "say", text: "never" }],
        },
      },
    };
    const rec = makeRecorder();
    makeRunner(script, rec.handlers).start();
    await flush();
    expect(rec.ended).toBe(1);
  });
});

describe("DialogueRunner — command args", () => {
  it("evaluates expression args when the command fires; literals pass through", async () => {
    const script: DialogueScript = {
      id: "args",
      start: "a",
      declare: { count: 2 },
      nodes: {
        a: {
          id: "a",
          steps: [
            {
              kind: "command",
              commands: [
                {
                  type: "give",
                  args: [
                    "sword",
                    {
                      kind: "binary",
                      op: "+",
                      left: { kind: "varRef", name: "count" },
                      right: { kind: "literal", value: 1 },
                    },
                    true,
                  ],
                },
              ],
            },
            { kind: "command", commands: [{ type: "plain", args: ["x", 1] }] },
          ],
        },
      },
    };
    const rec = makeRecorder();
    makeRunner(script, rec.handlers).start();
    await flush();
    expect(rec.commands.map((c) => c.command.args)).toEqual([
      ["sword", 3, true],
      ["x", 1],
    ]);
  });

  it("a set whose value is not a finite number is reported and skipped", async () => {
    const onError = vi.fn();
    const storage = new MemoryVariableStorage({ gold: 5 });
    const script: DialogueScript = {
      id: "nan",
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
                    op: "/",
                    left: { kind: "literal", value: 1 },
                    right: { kind: "literal", value: 0 },
                  },
                },
              ],
            },
          ],
        },
      },
    };
    makeRunner(script, makeRecorder().handlers, { storage, onError }).start();
    await flush();
    expect(storage.get("gold")).toBe(5);
    expect(onError).toHaveBeenCalledWith(
      expect.stringMatching(
        /ignored "set gold": the value is not a finite number, got Infinity/,
      ),
      undefined,
    );
  });
});

describe("DialogueRunner — goto leaveDetours", () => {
  it("drops pending detours, so the target's end ends the conversation", async () => {
    const script: DialogueScript = {
      id: "leave",
      start: "a",
      nodes: {
        a: {
          id: "a",
          steps: [
            { kind: "detour", target: "b" },
            { kind: "say", text: "never" },
          ],
        },
        b: {
          id: "b",
          steps: [{ kind: "goto", target: "c", leaveDetours: true }],
        },
        c: { id: "c", steps: [{ kind: "say", text: "c" }] },
      },
    };
    const rec = makeRecorder();
    const runner = makeRunner(script, rec.handlers);
    runner.start();
    await flush();
    expect(runner.getReturnStack()).toEqual([]);
    runner.advance();
    await flush();
    expect(lineTexts(rec)).toEqual(["c"]);
    expect(rec.ended).toBe(1);
  });
});

/** A random source that always draws `value` (0 → first pick, 0.99 → last). */
function fixedRandom(value: number): RandomService {
  return {
    float: () => value,
    range: (min, max) => min + value * (max - min),
    int: (min, max) => Math.min(max, Math.floor(min + value * (max - min + 1))),
    pick: (arr) =>
      arr[Math.min(arr.length - 1, Math.floor(value * arr.length))]!,
    shuffle: (arr) => arr,
    getSeed: () => 0,
  };
}

describe("DialogueRunner — select", () => {
  const script = (counters: boolean): DialogueScript => ({
    id: "barks",
    start: "a",
    declare: counters ? { n1: 0, n2: 0, n3: 0, gate: false } : { gate: false },
    nodes: {
      a: {
        id: "a",
        steps: [
          {
            kind: "select",
            options: [
              { target: "one", ...(counters ? { counter: "n1" } : {}) },
              { target: "two", ...(counters ? { counter: "n2" } : {}) },
              {
                target: "three",
                condition: "gate",
                priority: 5,
                ...(counters ? { counter: "n3" } : {}),
              },
            ],
          },
          { kind: "say", text: "none available" },
        ],
      },
      one: { id: "one", steps: [{ kind: "say", text: "one" }] },
      two: { id: "two", steps: [{ kind: "say", text: "two" }] },
      three: { id: "three", steps: [{ kind: "say", text: "three" }] },
    },
  });

  it("picks among available options at random and counts the pick", async () => {
    const storage = new MemoryVariableStorage({ n1: 0, n2: 0, n3: 0 });
    const rec = makeRecorder();
    makeRunner(script(true), rec.handlers, {
      storage,
      random: fixedRandom(0.99),
    }).start();
    await flush();
    expect(lineTexts(rec)).toEqual(["two"]);
    expect(storage.get("n2")).toBe(1);
  });

  it("prefers the least-picked options, cycling before repeating", async () => {
    const storage = new MemoryVariableStorage({ n1: 0, n2: 0, n3: 0 });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const rec = makeRecorder();
      makeRunner(script(true), rec.handlers, {
        storage,
        random: fixedRandom(0),
      }).start();
      await flush();
      seen.push(...lineTexts(rec));
    }
    expect(seen).toEqual(["one", "two", "one", "two"]);
  });

  it("among equally-picked options the highest priority wins", async () => {
    const storage = new MemoryVariableStorage({ gate: true });
    const rec = makeRecorder();
    makeRunner(script(true), rec.handlers, { storage }).start();
    await flush();
    expect(lineTexts(rec)).toEqual(["three"]);
  });

  it("with nothing available the conversation goes on to the next step", async () => {
    const rec = makeRecorder();
    makeRunner(
      {
        id: "none",
        start: "a",
        nodes: {
          a: {
            id: "a",
            steps: [
              {
                kind: "select",
                options: [
                  { target: "b", condition: { kind: "literal", value: false } },
                ],
              },
              { kind: "say", text: "fallthrough" },
            ],
          },
          b: { id: "b", steps: [{ kind: "say", text: "b" }] },
        },
      },
      rec.handlers,
    ).start();
    await flush();
    expect(lineTexts(rec)).toEqual(["fallthrough"]);
  });
});
