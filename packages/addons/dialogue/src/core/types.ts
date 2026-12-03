/**
 * Engine-agnostic dialogue model. Nothing in this folder imports `@yagejs/*`
 * — it's plain TypeScript so it can be unit-tested headless and lifted into a
 * standalone `@yagejs/dialogue` package later. Engine/UI/i18n touch points all
 * live behind adapters (see ../chrome, ../render, ../avatar, ./i18n).
 */

import type { DialogueText } from "./i18n.js";

export type NodeId = string;
export type SpeakerId = string;

/**
 * When a command attached to a `say` line fires, relative to its reveal:
 * `show` (as the line appears — default), `afterReveal` (once fully typed), or
 * `advance` (as the player leaves the line). Ignored for `command`/choice
 * commands, which fire inline. Skipping fires everything at show-time.
 */
export type CommandTiming = "show" | "afterReveal" | "advance";

/**
 * A side effect attached to a step or a choice. The runner handles the
 * built-in `set` (`{ type: "set", var, value }` writes a variable) itself and
 * surfaces every other command to the host, so the game decides what
 * `give-item` or `play-sfx` actually mean. `wait` (`{ type: "wait", seconds:
 * 2 }`) has a default handler that pauses on the conversation's clock; install
 * your own `wait` to replace it. Keep it a flat tagged record so scripts stay
 * JSON.
 */
export interface Command {
  readonly type: string;
  /**
   * If true, a handler that returns a promise *pauses* the conversation until it
   * resolves (the runner enters its `awaiting-command` wait-state). Use for
   * cinematic sequencing — "wait for the NPC to walk off, then continue". A
   * non-blocking handler's promise is fire-and-forget. For a `wait` command
   * it defaults to `true`.
   */
  readonly blocking?: boolean;
  /** Reveal-relative firing time for a `say`-line command. Default `show`. */
  readonly at?: CommandTiming;
  /**
   * Positional arguments. Each is a literal value or an {@link Expr} that is
   * evaluated when the command fires, so a handler always reads plain values
   * from {@link FiredCommand.args}. A string is a literal string here, never
   * parsed. A Yarn `<<give_item sword {$count}>>` compiles to
   * `{ type: "give_item", args: ["sword", <$count>] }`.
   */
  readonly args?: readonly (VarValue | Expr)[];
  readonly [key: string]: unknown;
}

/**
 * A command as a handler or observer receives it: the authored
 * {@link Command} with its `args` evaluated to plain values.
 */
export interface FiredCommand extends Command {
  readonly args?: readonly VarValue[];
}

/** Whether the runner is playing normally or fast-forwarding through a skip. */
export type RunMode = "play" | "skip";

/** Context handed to every command handler. */
export interface CommandContext {
  readonly mode: RunMode;
  /**
   * Write a variable through the conversation's {@link VariableStorage} — the
   * skill-check seam: a result a blocking command computes (`ctx.setVar("passed",
   * true)`) is read by a later condition. Routes through the same guarded write
   * as the `set` built-in, so a read-only `cells` accessor throws. A stale ctx
   * (after stop/replay) no-ops.
   */
  setVar(name: string, value: VarValue): void;
}

/**
 * A command handler. Return a promise from a `blocking` command to pause the
 * conversation until it resolves (cinematic sequencing). Handlers are installed
 * on the controller (`commands` map + optional `fallbackCommand`), with optional
 * per-`play()` overrides.
 */
export type CommandHandler = (
  command: FiredCommand,
  ctx: CommandContext,
) => void | Promise<void>;

/**
 * A boolean guard on a choice or step. Resolved against the conversation's
 * {@link VariableStorage} + installed functions:
 *
 * - a bare name (`"greeted"`) → truthy check on that variable;
 * - an atomic comparison `{ var, op, value }` (the degenerate one-level tree);
 * - a full {@link Expr} tree (`and`/`or`, arithmetic, `has_item("key")`, …);
 * - a `(vars) => boolean` predicate — TS-only, receives a materialized snapshot
 *   of the readable variables (doesn't survive JSON).
 */
export type Condition =
  | string
  | { readonly var: string; readonly op: CompareOp; readonly value: unknown }
  | Expr
  | ((vars: VarMap) => boolean);

/** Operators for the atomic `{ var, op, value }` condition (the degenerate
 *  comparison tree). Full expression trees use {@link BinaryOp}/{@link UnaryOp}. */
export type CompareOp =
  | "=="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "truthy"
  | "falsy";

export type VarValue = string | number | boolean | null;
export type VarMap = Record<string, VarValue>;

// ── Expression IR ───────────────────────────────────────────────────────────
// `Condition` and a `set`'s value are expression *trees*, not atomic
// comparisons — so `gold - 50` and `has_item("key") and not rude` are plain
// data. The operator set is modeled on Yarn Spinner, so the Yarn front-end
// (`formats/yarn/`) maps 1:1 onto this IR.

/** Comparison operators (symbol + Yarn word forms). `is`/`eq` ≡ `==`. */
export type ComparisonOp =
  | "=="
  | "!="
  | ">"
  | "<"
  | ">="
  | "<="
  | "eq"
  | "neq"
  | "gt"
  | "lt"
  | "gte"
  | "lte"
  | "is";
/** Boolean operators (symbol + word forms). */
export type LogicalOp = "and" | "&&" | "or" | "||" | "xor" | "^";
/** Arithmetic operators. `+` concatenates when either operand is a string. */
export type ArithmeticOp = "+" | "-" | "*" | "/" | "%";
export type BinaryOp = ComparisonOp | LogicalOp | ArithmeticOp;
/** Unary operators: logical negation (`not`/`!`) and numeric negation (`-`). */
export type UnaryOp = "not" | "!" | "-";

/** An expression node. Evaluates to a {@link VarValue} against an eval scope
 *  (variable reads + installed functions). */
export type Expr =
  | { readonly kind: "literal"; readonly value: VarValue }
  | { readonly kind: "varRef"; readonly name: string }
  | {
      readonly kind: "call";
      readonly fn: string;
      readonly args?: readonly Expr[];
    }
  | { readonly kind: "unary"; readonly op: UnaryOp; readonly operand: Expr }
  | {
      readonly kind: "binary";
      readonly op: BinaryOp;
      readonly left: Expr;
      readonly right: Expr;
    }
  | { readonly kind: "group"; readonly expr: Expr };

/**
 * The read/write bridge between a conversation and game state (Yarn's
 * `VariableStorage` shape). Names are **opaque** — the runtime imposes no
 * meaning on a name's characters; scoping/prefixing/nesting is the host's
 * policy. The addon ships a zero-config {@link MemoryVariableStorage}; a host
 * can supply its own or {@link compose} several (a {@link cells} accessor over
 * game state, an in-memory default for dialogue-locals + seeds, …). Storage
 * **persists** across `play()`s.
 */
export interface VariableStorage {
  /** Read a variable, or `undefined` if absent. */
  get(name: string): VarValue | undefined;
  /**
   * Write a variable. A read-only accessor (a `cells` getter without a setter)
   * throws.
   *
   * `value` can be `null` — the runtime writes it from a literal `null` in a
   * `set` directive (`set x = null`) and from reading an absent variable (a
   * `set a = undeclared` coerces the missing read to `null`). `null` means
   * **unset**: the storages that bridge to game state
   * ({@link createRecordStorage}, {@link createStoreStorage}) drop the name
   * instead of storing `null`, so `has()` reports it absent and a seeded
   * default can take over. {@link MemoryVariableStorage} keeps the literal
   * `null` — it is the dialogue-local scratch store, where an explicitly
   * nulled name is still a name the script declared.
   */
  set(name: string, value: VarValue): void;
  /** Whether the storage currently holds `name` (drives seed-if-absent). */
  has(name: string): boolean;
  /**
   * Enumerate the readable `(name, value)` pairs — backs `{token}` interpolation
   * params, `handle.getVars()`, and the `(vars) => boolean` predicate. A fully
   * opaque game store may enumerate fewer names; those then won't interpolate or
   * appear in `getVars()`, but direct `get`/`set`/`has` still work.
   */
  entries(): Iterable<readonly [string, VarValue]>;
}

/**
 * A pure, argument-capable read installed on the controller (`functions`). The
 * read-only counterpart to a `command`: `has_item("rusty-key")` in a condition.
 * Zero-arg reads need no function — a bare name reads {@link VariableStorage}.
 * MUST be cheap + side-effect-free (called on every condition test).
 */
export type DialogueFunction = (...args: VarValue[]) => VarValue;

/**
 * Per-`play()` options, layered over the controller-installed
 * storage/functions/commands for entity-specifics. `start` picks the node the
 * conversation begins at; `storage` replaces the controller's (use
 * {@link compose} to layer); `functions`/`commands` merge key-by-key with the
 * call site winning; `fallbackCommand` wins when set.
 */
export interface DialoguePlayOptions {
  /**
   * Node to begin at, instead of the script's `start`. One script can then
   * hold every conversation of a scene (a Yarn project's nodes, one per NPC)
   * and each `play()` picks its entry point. An unknown node throws
   * {@link DialoguePlayError} before anything changes.
   */
  readonly start?: NodeId | undefined;
  readonly storage?: VariableStorage | undefined;
  readonly functions?: Readonly<Record<string, DialogueFunction>> | undefined;
  readonly commands?: Readonly<Record<string, CommandHandler>> | undefined;
  readonly fallbackCommand?: CommandHandler | undefined;
}

/**
 * The typed, per-conversation handle returned by `play()`. Lets the host poke
 * variables live (`setVar`) and read them back (`getVars`) without growing
 * string-keyed methods on the controller. Generation-stamped: after
 * `stop()`/replay a stale handle no-ops (`setVar`) / returns an empty snapshot
 * (`getVars`).
 */
export interface DialogueHandle<Vars extends VarMap = VarMap> {
  /** Write a variable through the conversation's storage (guarded). On the
   *  {@link defineScript} path both the name AND the value are typed to the
   *  script's declared variables — a wrong-typed value is a compile error.
   *  (`ctx.setVar` stays loosely typed: command handlers are installed on the
   *  controller, not bound to any one script's variable types.) */
  setVar<K extends keyof Vars & string>(name: K, value: Vars[K]): void;
  /** Snapshot of the storage's enumerable variables. */
  getVars(): Readonly<Vars>;
}

/** A single line of dialogue spoken by an optional speaker. */
export interface SayStep {
  readonly kind: "say";
  readonly speaker?: SpeakerId;
  /** Authored text, or a catalog message whose fallback is the authored
   *  text. Markup is allowed in both. */
  readonly text: DialogueText;
  /** Computed `{name}` tokens for {@link text}. See {@link TextExpressions}. */
  readonly expressions?: TextExpressions;
  /** Expression variant for the speaker's avatar (e.g. "happy", "angry"). */
  readonly expression?: string;
  /** Reveal-speed multiplier for this whole line (1 = base). */
  readonly speed?: number;
  /** If set, the line auto-advances this many seconds after it fully reveals. */
  readonly autoAdvance?: number;
  readonly commands?: readonly Command[];
  /** Opaque preset name for per-line layout/variant (presenter interprets). */
  readonly view?: string;
  /** Opaque per-line hint bag (presenter/chrome interprets). */
  readonly meta?: Readonly<Record<string, unknown>>;
  /** Voice-clip id (audio handler interprets; reveal may sync to it). */
  readonly voice?: string;
}

export interface ChoiceOption {
  /** Authored text or catalog message. Markup allowed. */
  readonly text: DialogueText;
  /** Computed `{name}` tokens for {@link text} and {@link disabledReason}. See
   *  {@link TextExpressions}. */
  readonly expressions?: TextExpressions;
  /** Node to jump to when picked. Omit to just continue the current node. */
  readonly target?: NodeId;
  readonly condition?: Condition;
  /** Hide this option once it has been picked. Tracked per conversation, NOT
   *  in the variable storage, so it resets on a fresh `play()`. */
  readonly once?: boolean;
  /**
   * What to do when this option's {@link condition} is **false**. Default
   * `"hidden"` (the option is filtered out). `"disabled"` keeps it on screen as
   * a non-selectable, greyed-out row (the Disco-Elysium "[Strength 8] Force the
   * door" pattern — the player learns the gate exists). Governs condition
   * failures only: a spent `once` option is **always** hidden regardless. A step
   * whose only-enabled count drops to zero is skipped, so a disabled row never
   * causes a soft-lock.
   */
  readonly presentation?: "hidden" | "disabled";
  /** Short reason shown beside a `"disabled"` row where the layout allows (e.g.
   *  "Requires the rusty key"). Resolved through the i18n adapter like the
   *  option text, so `{token}`s interpolate. */
  readonly disabledReason?: DialogueText;
  readonly commands?: readonly Command[];
  /** Opaque per-choice hint bag (tone/icon/position for fancy choice UIs). */
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface ChoiceStep {
  readonly kind: "choice";
  /** Optional prompt shown above the options. */
  readonly text?: DialogueText;
  /** Computed `{name}` tokens for the prompt. See {@link TextExpressions}. */
  readonly expressions?: TextExpressions;
  readonly speaker?: SpeakerId;
  readonly options: readonly ChoiceOption[];
  /** Presentation preset for the prompt/chrome (e.g. "box"/"bubble"), like a
   *  say's `view` — lets a composite chrome route the choice the same way. */
  readonly view?: string;
  /**
   * `false` drops the prompt's inline pauses and `[name/]` markers, so the
   * prompt shows its text without firing them. For a prompt that repeats a line
   * that just played them (Yarn's line before options). Default `true`.
   */
  readonly promptEffects?: boolean;
  readonly meta?: Readonly<Record<string, unknown>>;
}

/** Fire commands without showing anything (set a var, emit a game event). */
export interface CommandStep {
  readonly kind: "command";
  readonly commands: readonly Command[];
  /** Optional conditional jump; if `condition` passes, jump to `target`. */
  readonly condition?: Condition;
  readonly target?: NodeId;
}

/**
 * A goto or detour target: a node id, or an expression evaluated when the step
 * runs (a Yarn `<<jump {$next}>>`). An expression that doesn't name a node of
 * the script is reported through `onError` and ends the conversation.
 */
export type StepTarget = NodeId | Expr;

/** Unconditional jump to another node. */
export interface GotoStep {
  readonly kind: "goto";
  readonly target: StepTarget;
  /**
   * Also drop every pending {@link DetourStep}, so finishing `target` ends the
   * conversation instead of returning (a Yarn `<<jump>>`). By default a jump
   * inside a detour keeps it pending: `target` returns to the detour's caller
   * when it finishes.
   */
  readonly leaveDetours?: boolean;
}

/**
 * Let the runtime pick one branch — a random bark, or the best-fitting
 * storylet. Of the options whose `condition` holds, the runner keeps those
 * picked the fewest times (read from each option's `counter` variable), then
 * those with the highest `priority`, then picks one of the rest at random, adds
 * 1 to its `counter`, and jumps to its `target` (pending detours stay pending,
 * as with a {@link GotoStep}). With no option available the conversation goes
 * on to the next step. Yarn line groups (`=>`) and node groups (`when:`)
 * compile to this.
 */
export interface SelectStep {
  readonly kind: "select";
  readonly options: readonly SelectOption[];
}

export interface SelectOption {
  readonly target: NodeId;
  readonly condition?: Condition;
  /** Preferred over lower priorities once the pick counts tie. Default 0. */
  readonly priority?: number;
  /**
   * Variable holding how many times this option was picked. The runner reads
   * it to prefer the least-picked options and adds 1 when it picks this one,
   * so a group cycles through its options before repeating. Without it the
   * option always counts as never picked.
   */
  readonly counter?: string;
}

/**
 * Run another node, then come back: the conversation continues at the step
 * after this one once the target node finishes (it runs off its last step or
 * reaches a {@link ReturnStep}). Detours nest. An {@link EndStep} inside a
 * detour still ends the whole conversation.
 */
export interface DetourStep {
  readonly kind: "detour";
  readonly target: StepTarget;
}

/**
 * Leave the current node early. Inside a detour, the conversation continues
 * after the {@link DetourStep} that entered it; otherwise it ends. Running off
 * the last step of a node behaves the same way.
 */
export interface ReturnStep {
  readonly kind: "return";
}

/** Ends the conversation immediately. */
export interface EndStep {
  readonly kind: "end";
}

export type Step =
  | SayStep
  | ChoiceStep
  | CommandStep
  | GotoStep
  | SelectStep
  | DetourStep
  | ReturnStep
  | EndStep;

/**
 * Computed values for a text's `{name}` tokens: each entry is an expression
 * (an {@link Expr}, or a string parsed like a condition) evaluated every time
 * the text is shown, and its value fills the `{name}` token of the same name.
 * A token with no entry reads the variable of that name.
 *
 * ```ts
 * { kind: "say", text: "That leaves {left} gold.", expressions: { left: "gold - 50" } }
 * ```
 *
 * The text itself keeps only the token, so a translated catalog entry carries
 * `{left}` too, never the expression.
 */
export type TextExpressions = Readonly<Record<string, Expr | string>>;

export interface DialogueNode {
  readonly id: NodeId;
  readonly steps: readonly Step[];
}

/** How a speaker's avatar is presented (the presenter implementation decides). */
export interface AvatarRef {
  /** "portrait" → a sprite beside the box; "scene" → an existing world entity. */
  readonly kind: "portrait" | "scene";
  /** Presenter-specific handle: a texture id for portraits, an entity name for scene. */
  readonly ref: string;
  /** Map of expression id → presenter-specific variant (texture/frame/anim). */
  readonly expressions?: Record<string, string>;
  /** Side the portrait sits on. Default "left". */
  readonly side?: "left" | "right";
  /** Mirror portrait artwork horizontally. Default false; independent of side. */
  readonly flipX?: boolean;
}

/**
 * An authored speaker. The speaker's id is its key in the {@link DialogueScript.speakers}
 * map — the loader stamps it onto a {@link LoadedSpeaker} at load time, so authors
 * never repeat it. A key/id mismatch is therefore impossible to write.
 */
export interface SpeakerDef {
  /** Display name: authored text or catalog message. */
  readonly name: DialogueText;
  /** Name-plate tint (0xRRGGBB). */
  readonly color?: number;
  readonly avatar?: AvatarRef;
}

/**
 * A speaker as the runtime sees it: an authored {@link SpeakerDef} with its `id`
 * stamped from the `speakers` map key by the loader. Presenters anchor actors by
 * this `id`; it always equals the map key.
 */
export interface LoadedSpeaker extends SpeakerDef {
  readonly id: SpeakerId;
}

export interface DialogueScript {
  readonly id: string;
  readonly start: NodeId;
  readonly nodes: Record<NodeId, DialogueNode>;
  readonly speakers?: Record<SpeakerId, SpeakerDef>;
  /**
   * Declared variable **defaults** (Yarn `<<declare>>` / `InitialValues`). On
   * `play()`, each applies **only if the installed storage doesn't already
   * `has` the name** (seed-if-absent) — a game-linked value always wins, the
   * addon never clobbers. The default's value also fixes the variable's inferred
   * type on the {@link defineScript} path. Variables **persist** in storage
   * across plays (cycling-NPC counters, quest progress); a script re-inits a
   * value explicitly to reset it. (A choice's `once` flag is per-conversation
   * cursor state, not a stored variable — see {@link ChoiceOption.once}.)
   */
  readonly declare?: VarMap;
}

/**
 * A {@link DialogueScript} after {@link loadScript}: structurally validated,
 * frozen, and with each speaker's `id` stamped from its map key. The runner and
 * session only ever see this shape, so every `speaker.id` they read equals the
 * key.
 */
export type LoadedScript = Omit<DialogueScript, "speakers"> & {
  readonly speakers?: Record<SpeakerId, LoadedSpeaker>;
};

// ── Parsed inline markup (produced by markup.ts) ───────────────────────────

export interface RunStyle {
  readonly bold?: boolean;
  readonly italic?: boolean;
  /** 0xRRGGBB. */
  readonly color?: number;
  /**
   * Animated effect applied to the whole run — an **open vocabulary** the
   * presenter interprets, like an inline marker name. The bundled text presenter
   * animates the {@link BuiltinEffectId}s; a custom text channel can animate any
   * name; an effect a presenter doesn't recognize renders as plain styled text.
   * `bold`/`italic`/`color`/`speed` are the typed, universal set — `effect` is
   * the one open dimension.
   */
  readonly effect?: string;
  /** Reveal-speed multiplier for characters in this run. */
  readonly speed?: number;
}

/** The text effects the bundled renderer presenter animates out of the box.
 *  {@link RunStyle.effect} is an open string; these are just the built-ins — a
 *  documented reference, not a closed set the parser enforces. */
export type BuiltinEffectId = "wave" | "shake" | "pulse" | "rainbow";

/** A contiguous span of text sharing one style. */
export interface TextRun {
  readonly text: string;
  readonly style: RunStyle;
  /**
   * Number of graphemes (user-perceived characters) in `text` — NOT
   * `text.length`. All reveal bookkeeping counts graphemes, because that is
   * the unit the renderer splits into glyph nodes (one per grapheme), so an
   * emoji / ZWJ sequence / combining mark counts as 1.
   */
  readonly graphemeCount: number;
}

/**
 * A self-closing `[pause=0.6/]` token — a zero-width timing hold the reveal
 * arms when the cursor reaches its offset. One member of the unified
 * {@link RevealToken} stream; `kind` discriminates it from a {@link MarkerToken}.
 */
export interface PauseToken {
  readonly kind: "pause";
  /** Grapheme index into the flattened text where the pause occurs. */
  readonly atChar: number;
  /** Hold duration in seconds (always > 0; a non-positive `[pause=0/]` emits no token). */
  readonly seconds: number;
}

/**
 * A self-closing inline marker (`[name k=v/]`) that fires as a **reveal event**
 * when the typewriter cursor reaches its char offset — the sibling of
 * {@link PauseToken}, but a one-shot consequence rather than a timing hold. The
 * canonical use is positional SFX (`[sfx=ding/]`) and a mid-line face change
 * (`[expression=happy/]`); the addon interprets none of the names (the avatar
 * channel reads `[expression]`, the host reads the rest). The Yarn self-named
 * shortcut `[name=val/]` ≡ `[name name=val/]`, so it composes with explicit
 * props (`[shake=500 amount=3/]` → `{ shake: "500", amount: "3" }`).
 */
export interface MarkerToken {
  readonly kind: "marker";
  /** Grapheme index into the flattened text where the marker fires. */
  readonly atChar: number;
  /** Marker name (lower-cased), e.g. `expression`, `sfx`, `shake`. */
  readonly name: string;
  /** Parsed `key=value` props (all string-valued). `[expression=happy/]` →
   *  `{ expression: "happy" }` via the self-named shortcut. */
  readonly props: Readonly<Record<string, string>>;
}

/**
 * One inline control token interleaved between text runs during reveal — a
 * timing {@link PauseToken} or a fire-and-forget {@link MarkerToken}. They share
 * one ordered stream on {@link ParsedText.tokens}, so **source order is drain
 * order**: `[pause=0.6/][shake/]` holds then fires; `[shake/][pause=0.6/]` fires
 * then holds.
 */
export type RevealToken = PauseToken | MarkerToken;

/** Result of parsing one line's markup. */
export interface ParsedText {
  readonly runs: readonly TextRun[];
  /** Inline pause + marker tokens in source (left-to-right) order — the order
   *  the reveal drains them. Empty when the line has none. */
  readonly tokens: readonly RevealToken[];
  /** Total grapheme count across all runs (the reveal denominator). */
  readonly length: number;
}
