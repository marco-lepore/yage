import { ServiceKey } from "@yagejs/core";
import type {
  Phase,
  RendererAdapter,
  RendererPointerCamera,
  Vec2,
} from "@yagejs/core";
import type { InputManager } from "./InputManager.js";

/** Service key for the InputManager. */
export const InputManagerKey = new ServiceKey<InputManager>("inputManager");

/**
 * Minimal camera surface needed by InputManager for pointer world-coord
 * conversion. Alias of the cross-package `RendererPointerCamera` contract.
 */
export type CameraLike = RendererPointerCamera;

/**
 * Minimal renderer surface needed by InputPlugin for canvas access and
 * coordinate mapping. Alias of the cross-package `RendererAdapter` contract.
 */
export type RendererLike = RendererAdapter;

/**
 * The slice of core's `SystemScheduler` the InputManager reads to resolve a
 * query's execution context: which phase is running, and which fixed step.
 * Structural so tests can substitute a stub.
 */
export interface SchedulerLike {
  /** Phase whose systems are executing right now, or `null` outside any phase. */
  readonly currentPhase: Phase | null;
  /** Monotonic count of fixed steps started; identifies the running step during `Phase.FixedUpdate`. */
  readonly fixedStepIndex: number;
}

/**
 * A time source a hold duration or a buffered-press window can be measured on.
 * `SceneTime` satisfies it, so a caller passes the scene's own clock:
 * `input.getHoldDuration("charge", { clock: this.use(SceneTimeKey) })`.
 *
 * The input plugin registers the `SceneTime` of every scene the engine enters,
 * and those are the only clocks the queries accept: presses and hold starts are
 * stamped on each known clock as they happen, which a clock the manager has
 * never seen cannot receive. Satisfying this shape does not on its own make an
 * object usable.
 */
export interface InputClock {
  /** Seconds elapsed on this clock. Monotonically non-decreasing. */
  readonly elapsed: number;
}

/** Options for `InputManager.consumeBufferedPress`. */
export interface BufferedPressOptions {
  /**
   * Clock the window is measured on — the `SceneTime` of a scene on the stack.
   * Any other clock throws. Omit for the raw input clock (`getClockTime()`),
   * which ignores pause and time scale.
   */
  clock?: InputClock;
}

/**
 * Options for the hold-duration queries: `getHoldDuration`, `isHeldFor`,
 * `isJustHeldFor`, `getReleaseDuration`, `isJustTapped`, and
 * `isJustReleasedAfter`.
 */
export interface HoldDurationOptions {
  /**
   * Clock the duration is measured on — the `SceneTime` of a scene on the
   * stack. Any other clock throws. Omit for the raw input clock
   * (`getClockTime()`), which ignores pause and time scale.
   */
  clock?: InputClock;
}

/** Default seconds a held action waits before its first repeat. */
export const DEFAULT_REPEAT_DELAY = 0.35;
/** Default seconds between repeats after the first. */
export const DEFAULT_REPEAT_INTERVAL = 0.1;

/**
 * Options for `InputManager.isJustPressed`.
 *
 * `clock` selects the clock the repeat schedule is counted on: the
 * `SceneTime` of a scene on the stack. The initial press edge always resolves
 * against the caller's frame or fixed-step window. Omitted, repeats count on
 * the raw input clock, so a menu keeps repeating while the scene under it is
 * paused.
 */
export interface PressRepeatOptions extends HoldDurationOptions {
  /** Whether a held action produces repeat edges. Default `false`. */
  repeat?: boolean;
  /** Seconds held before the first repeat. Default 0.35. */
  repeatDelay?: number;
  /** Seconds between repeats after the first. Default 0.1. */
  repeatInterval?: number;
}

/** Configuration for the InputPlugin. */
export interface InputConfig {
  /** Target element for pointer events (default: canvas from renderer, or document). */
  target?: HTMLElement;
  /** Action map: action name -> array of physical key codes. */
  actions?: ActionMapInput;
  /** Input groups: group name -> array of action names belonging to it. */
  groups?: Readonly<Record<string, readonly string[]>>;
  /** Key codes to call preventDefault() on (default: none). */
  preventDefaultKeys?: readonly string[];
  /**
   * Optional override for the renderer service key. When omitted, InputPlugin
   * auto-resolves `RendererAdapterKey` — the canonical `@yagejs/renderer`
   * plugin registers itself under that key, so pointer events target its
   * canvas and coordinates route through `canvasToVirtual` out of the box.
   * Set this only if you ship a custom renderer registered under a different
   * key.
   */
  rendererKey?: ServiceKey<RendererAdapter>;
  /** Finite deadzone thresholds in `[0, 1)`. */
  deadzones?: {
    /** Radial deadzone applied to stick magnitude (default 0.15). */
    stick?: number;
    /** Lower deadzone for trigger analog values (default 0.05). */
    trigger?: number;
  };
  /**
   * Trigger value at which `GamepadLT`/`GamepadRT` fire as button edges in the
   * action map (default 0.5). Must be finite and in `(0, 1]`. Below this, the
   * trigger remains "released" for `isPressed` purposes; the analog
   * `getTrigger` value is unaffected.
   */
  triggerThreshold?: number;
  /**
   * Whether to poll `navigator.getGamepads()` each frame (default `true`).
   * Disable to use only synthetic input via `fireGamepadButton`/`fireGamepadAxis`
   * — useful for inspector probes that want deterministic state.
   */
  pollGamepads?: boolean;
  /**
   * Invert vertical scroll so positive `dy` means up (default `false`,
   * matching the W3C convention where positive `deltaY` is "scroll content
   * down"). Affects both `onWheel` callbacks and `WheelUp/Down` action edges.
   */
  wheelInvertY?: boolean;
  /**
   * Call `preventDefault()` on incoming wheel events so the page does not
   * scroll. Default `false` — opt in only if your game canvas should swallow
   * scroll. The listener is attached as `{ passive: false }` when this is
   * enabled so `preventDefault()` actually takes effect.
   */
  preventDefaultWheel?: boolean;
}

/**
 * Unit of a wheel delta, as `WheelEvent.deltaMode`: `0` pixels, `1` lines,
 * `2` pages.
 */
export type WheelDeltaMode = 0 | 1 | 2;

/** Details of a wheel event, passed to {@link InputManager.onWheel} listeners. */
export interface WheelInfo {
  /**
   * Unit of `dx` / `dy` (`WheelEvent.deltaMode`): `0` pixels, `1` lines,
   * `2` pages. Scale line and page deltas before comparing them with pixels.
   */
  readonly deltaMode: WheelDeltaMode;
  /**
   * When the browser created the event (`WheelEvent.timeStamp`), in
   * milliseconds on the page's `performance.now()` clock. The gap between
   * events tells a touchpad's dense stream of small deltas from a wheel's
   * separate notches.
   */
  readonly timeStamp: number;
}

/** Information about a connected gamepad. */
export interface GamepadInfo {
  /** Index in `navigator.getGamepads()`. May change if pads are hot-swapped. */
  index: number;
  /** Browser-reported gamepad identifier (vendor + product). */
  id: string;
}

/**
 * Named gamepad analog axis. Sticks are exposed per axis (`leftX`/`leftY`,
 * etc.); triggers (`leftTrigger`/`rightTrigger`) carry the W3C
 * `GamepadButton.value` for buttons 6/7 under standard mapping.
 */
export type GamepadAxisKey =
  | "leftX"
  | "leftY"
  | "rightX"
  | "rightY"
  | "leftTrigger"
  | "rightTrigger";

/**
 * Class of physical pointer device. Sourced from `PointerEvent.pointerType` on
 * real input; defaults to `"mouse"` for synthetic injection.
 */
export type PointerType = "mouse" | "pen" | "touch";

/**
 * Read-only view of a tracked pointer. Returned from {@link InputManager.getPointers}
 * and the per-pointer event hooks. Treat as immutable — fields reflect the
 * pointer's state at query time and are not retained between frames.
 */
export interface PointerInfo {
  /** Browser-assigned `PointerEvent.pointerId`, or the synthetic id passed via `firePointer*`. */
  readonly id: number;
  /** Monotonic identity of this pointer press cycle. */
  readonly generation: number;
  /** Position in screen-space pixels (already routed through `canvasToVirtual` if available). */
  readonly screenPos: Vec2;
  /** Source device class. */
  readonly type: PointerType;
  /** Whether the browser flagged this as the primary pointer (`PointerEvent.isPrimary`). */
  readonly isPrimary: boolean;
  /** Currently-held button indices (0=left/primary, 1=middle, 2=right). */
  readonly buttons: ReadonlySet<number>;
  /** Convenience mirror of `buttons.size > 0`. */
  readonly isDown: boolean;
  /**
   * The button whose state changed for the event this snapshot was delivered
   * with: `0`=left/primary, `1`=middle, `2`=right. `-1` when not applicable —
   * `onPointerMove`, `pointercancel`-driven up notifications, and query
   * snapshots from {@link InputManager.getPointers} / `getPointer`.
   *
   * Use this — not `buttons` — to filter by button inside an `onPointerDown`
   * / `onPointerUp` listener: those listeners are notified *before* the edge
   * is drained into `buttons`, so `buttons` does not yet reflect this event.
   */
  readonly button: number;
}

/** Filter for {@link InputManager.getPointerPresses} and {@link InputManager.getPointerReleases}. */
export interface PointerPressOptions {
  /** Button edge to include. Omit to include every button. */
  button?: number;
  /** Whether claimed edges are returned. Default: `"exclude"`; any other value throws. */
  consumed?: "exclude" | "include" | "only";
}

/** Options for {@link InputManager.tryGetPointerPosition} and {@link InputManager.tryGetPointerScreenPosition}. */
export interface PointerPositionOptions {
  /**
   * Whether a claimed pointer (see {@link InputManager.consumePointer}) can be
   * the one read. `"exclude"` reads the pointer that would be primary if
   * claimed pointers were not tracked, so a finger holding an on-screen button
   * does not move the aim. A mouse whose press is claimed reads as absent
   * until its button is released. Default: `"include"`.
   */
  consumed?: "include" | "exclude";
}

/** Button release or interrupted press retained for the current rendered frame. */
export interface PointerReleaseInfo extends PointerInfo {
  /** Last known world position at release or cancellation. */
  readonly worldPos: Vec2;
  /** Whether the press cycle was claimed. */
  readonly consumed: boolean;
  /** A cancel ends the entire cycle without a player lift. */
  readonly reason: "release" | "cancel";
}

/** Pointer-down edge retained for the current rendered frame. */
export interface PointerPressInfo extends PointerInfo {
  /**
   * Position converted through the pointer camera when the press was applied
   * (the {@link InputManager.setCamera} override, or else the primary camera
   * of the topmost scene on the stack that has one), or `screenPos` when none
   * applies.
   */
  readonly worldPos: Vec2;
  /** Whether UI or another pointer listener claimed this press. */
  readonly consumed: boolean;
}

/**
 * An independently releasable producer of sustained action presses.
 *
 * Create one per virtual device or automation driver. Two sources can hold
 * the same action without either source releasing the other's press.
 */
export interface InputActionSource {
  /** Start or end this source's hold. Starting an unknown action throws. */
  setHeld(action: string, held: boolean): void;
  /** Release every action held by this source. */
  releaseAll(): void;
}

/**
 * Per-event payload assembled by {@link InputPlugin} from each `PointerEvent`
 * (or by `firePointer*` for synthetic injection) and forwarded to the manager's
 * internal pointer handlers.
 *
 * @internal
 */
export interface PointerEventInfo {
  id: number;
  screenX: number;
  screenY: number;
  type: PointerType;
  isPrimary: boolean;
  /**
   * The button whose state changed for this event. `-1` for events that don't
   * change button state (move-only). Down/up handlers ignore `-1`.
   */
  button: number;
}

/** Maps action names to arrays of physical key codes. */
export type ActionMapDefinition = Record<string, string[]>;

/**
 * An action map a caller hands to the engine: action name to physical key
 * codes. Every reader copies each key list, so a frozen object and an `as
 * const` literal both fit.
 */
export type ActionMapInput = Readonly<Record<string, readonly string[]>>;

/** How to handle a conflict when rebinding a key already used by another action in the same group. */
export type InputConflictPolicy = "replace" | "keep-both" | "reject";

/** Options for {@link InputManager.rebind}. */
export interface RebindOptions {
  /** Index of the binding slot to replace. Appends if the slot does not exist. */
  slot?: number;
  /** How to resolve conflicts with other actions in the same group(s). Default: `"reject"`. */
  conflict?: InputConflictPolicy;
}

/** Result of a {@link InputManager.rebind} call. */
export interface RebindResult {
  /** Whether the rebind succeeded. */
  ok: boolean;
  /** Present when `ok` is false due to a conflict with `conflict: "reject"`. */
  conflict?: { action: string; key: string };
}
