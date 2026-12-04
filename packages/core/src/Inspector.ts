import { Transform } from "./Transform.js";
import { Entity } from "./Entity.js";
import { Component } from "./Component.js";
import { Scene } from "./Scene.js";
import { Vec2 } from "./Vec2.js";
import { StateMachine } from "./StateMachine.js";
import { getPointerBlockerOwner } from "./ui-consume-registry.js";
import type { SceneManager } from "./SceneManager.js";
import type { GameLoop } from "./GameLoop.js";
import type { EventBus, EngineEvents } from "./EventBus.js";
import type { CallbackErrorRecord } from "./ErrorBoundary.js";
import {
  EngineContext,
  ErrorBoundaryKey,
  HostKey,
  ServiceKey,
  SystemSchedulerKey,
} from "./EngineContext.js";
import type { HostLifecycle, HostOS } from "./Host.js";
import { RandomKey } from "./Random.js";
import { SceneRandomSourceKey } from "./SceneRandomSource.js";
import {
  RendererAdapterKey,
  type RendererAdapter,
  type RendererPointerEventType,
  type RendererUIHit,
} from "./RendererAdapter.js";
import { SceneTimeKey } from "./SceneTime.js";
import {
  assertDriveMaxFrames,
  DEFAULT_DRIVE_MAX_FRAMES,
  driveFramesUsed,
  driveWhileHolding,
} from "./internal/driveSupport.js";

/**
 * The renderer-adapter members {@link Inspector.pointer} calls. A foreign
 * adapter that implements fewer is named the missing one by the guard.
 */
const POINTER_ADAPTER_MEMBERS = [
  "canvasToVirtual",
  "hitTestUIPath",
  "dispatchPointerEvent",
] as const;

/**
 * Rounds one virtual-space bound to a thousandth of a pixel. The matrix round
 * trip that produces it leaves noise in a float's last digits, and that noise
 * changes with the canvas size, so unrounded boxes make the snapshot differ
 * between two hosts with nothing moved. A thousandth of a pixel is far below
 * the accuracy a click needs. Adding zero folds a rounded `-0` into `0`.
 */
function roundBound(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}

/** The axis-aligned box around a UI element's projected corners, rounded. */
function boundsAround(
  corners: readonly { x: number; y: number }[],
): NonNullable<UINodeSnapshot["bounds"]> {
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    x: roundBound(left),
    y: roundBound(top),
    width: roundBound(Math.max(...xs) - left),
    height: roundBound(Math.max(...ys) - top),
  };
}

/**
 * Whether a UI element's projected corners `(0, 0)`, `(w, 0)` and `(0, h)`
 * span any area. A box scaled to 0 on one axis spans none even when turned,
 * where the box around it still has an area. The tolerance is relative to the
 * edge lengths, so rounding in the projection still counts as flat.
 */
function spansArea(corners: readonly { x: number; y: number }[]): boolean {
  const [origin, u, v] = corners as [
    { x: number; y: number },
    { x: number; y: number },
    { x: number; y: number },
  ];
  const ux = u.x - origin.x;
  const uy = u.y - origin.y;
  const vx = v.x - origin.x;
  const vy = v.y - origin.y;
  return (
    Math.abs(ux * vy - uy * vx) > 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy)
  );
}

/**
 * Thrown internally by a drive's frame-budget guard once `maxFrames` is
 * spent. `executeDrive` catches its own marker to report `timedOut: true`
 * rather than surfacing it as the callback's own failure.
 */
class DriveBudgetExceededError extends Error {
  constructor(maxFrames: number) {
    super(`Drive exceeded its frame budget of ${maxFrames} frames.`);
    this.name = "DriveBudgetExceededError";
  }
}

// Duplicate service keys locally to avoid runtime deps on optional packages.
const InputManagerRuntimeKey = new ServiceKey<InputManagerLike>("inputManager");
const PhysicsWorldManagerRuntimeKey = new ServiceKey<PhysicsWorldManagerLike>(
  "physicsWorldManager",
);
const RendererRuntimeKey = new ServiceKey<RendererLike>("renderer");

/**
 * Mirrors `GamepadAxisKey` from `@yagejs/input` as a local union so the
 * Inspector contract gets compile-time literal checking without taking a
 * runtime dependency on the input package.
 */
export type InspectorGamepadAxisKey =
  | "leftX"
  | "leftY"
  | "rightX"
  | "rightY"
  | "leftTrigger"
  | "rightTrigger";

/**
 * Options for synthetic pointer injection. Pass `id` / `type` / `isPrimary`
 * to drive a non-primary, touch, or pen pointer in deterministic tests. All
 * fields are optional and default to a primary mouse pointer with `id: 1`.
 */
export interface InspectorPointerOpts {
  id?: number;
  type?: "mouse" | "pen" | "touch";
  isPrimary?: boolean;
}

/**
 * What {@link Inspector.pointer} aims at: a {@link UINodeSnapshot.id}, whose
 * `bounds` centre becomes the point, or a virtual-space point itself.
 */
export type InspectorPointerTarget = string | { x: number; y: number };

/** Which mouse button `click`, `down` and `up` carry. Left (`0`) by default. */
export interface InspectorPointerButtonOpts {
  button?: 0 | 1 | 2;
}

/**
 * What the hit test found under a pointer verb's point, read before any event
 * is dispatched.
 */
export interface InspectorPointerHit {
  /**
   * Every user-interface node the hit chain crosses, innermost first, and
   * empty when the point reached no node. A button's label is a node in its
   * own right and sits on top of the button, so the innermost node under a
   * labelled button is its label. Search the chain for the element you mean:
   *
   * ```ts
   * expect(hit.path.some((node) => node.type === "UIButton")).toBe(true);
   * ```
   */
  path: ReadonlyArray<{ id: string; type: string }>;
  /**
   * The virtual-space point the verb aimed at. A `hitTest` reports it having
   * dispatched nothing there.
   */
  point: { x: number; y: number };
  /** Whether the hit chain crosses a pointer-consume surface. */
  consumed: boolean;
  /**
   * `null` unless the point landed on the pointer blocker of a modal focus
   * scope reading input, which swallows the pointer everywhere around the
   * scope. Then `scope` is the user-interface node that hosts the scope, or
   * `null` when the host is not a node (a React `UIRoot`'s own scope).
   */
  blocker: { scope: { id: string; type: string } | null } | null;
}

/** One user-interface element, paired with the snapshot identity it carries. */
interface UIIndexEntry {
  id: string;
  type: string;
  bounds: UINodeSnapshot["bounds"];
  /** Whether the element is drawn with any area a pointer can hit. */
  drawnWithArea: boolean;
  displayObject: object | undefined;
}

/** A renderer adapter carrying the members the pointer verbs require. */
type PointerCapableAdapter = RendererAdapter &
  Required<Pick<RendererAdapter, (typeof POINTER_ADAPTER_MEMBERS)[number]>>;

/** A resolved pointer target: where to click, and what the renderer says is there. */
interface ResolvedPointerTarget {
  adapter: PointerCapableAdapter;
  point: { x: number; y: number };
  hit: InspectorPointerHit;
}

interface InputManagerLike {
  fireKeyDown(code: string): void;
  fireKeyUp(code: string): void;
  firePointerMove(x: number, y: number, opts?: InspectorPointerOpts): void;
  firePointerDown(button?: 0 | 1 | 2, opts?: InspectorPointerOpts): void;
  firePointerUp(button?: 0 | 1 | 2, opts?: { id?: number }): void;
  /** `code` is a gamepad code string (e.g. `"GamepadA"`, `"GamepadLT"`). */
  fireGamepadButton(code: string, pressed: boolean): void;
  fireGamepadAxis(side: InspectorGamepadAxisKey, value: number): void;
  fireAction(name: string): void;
  clearAll(): void;
  snapshotState(): InputStateSnapshot;
}

interface PhysicsWorldManagerLike {
  getContext(scene: Scene): { world: PhysicsWorldLike } | undefined;
}

interface PhysicsWorldLike {
  snapshot(): PhysicsSnapshot;
}

interface RendererLike {
  captureCanvas(): HTMLCanvasElement;
}

interface CameraComponentLike {
  enabled: boolean;
  position: { x: number; y: number };
  zoom: number;
  rotation: number;
  priority?: number;
  cameraName?: string;
}

interface UIElementLike {
  constructor: { name: string };
  children?: readonly UIElementLike[];
  yogaNode?: {
    getComputedLayout(): {
      left: number;
      top: number;
      width: number;
      height: number;
    };
  };
  /**
   * The element's own display container, matched structurally so core keeps
   * no dependency on `@yagejs/ui`. Mapping a point through it is the only way
   * to place the element on the canvas: Yoga reports a parent-relative box,
   * and the surface anchor is applied to the container rather than to Yoga.
   */
  displayObject?: {
    toGlobal(point: { x: number; y: number }): { x: number; y: number };
  };
  /**
   * The element's own interaction state, matched structurally so core keeps
   * no dependency on `@yagejs/ui`. Fills {@link UINodeSnapshot.state}.
   *
   * @internal
   */
  _inspectState?(): unknown;
}

/** Backward-compatible summary snapshot returned by query helpers. */
export interface EntitySnapshot {
  id: number;
  name: string;
  /**
   * Inspector-assigned id of the entity's scene — the same value as
   * `getSceneStack()[].id` and `snapshot().scenes[].id`.
   */
  sceneId: string;
  tags: string[];
  components: string[];
  position?: { x: number; y: number };
  /**
   * `entity.isActive` — own activeness AND every ancestor's. `getEntities()`
   * lists dormant entities and a lookup by entity id reaches them; a lookup
   * by name does not, so this is how a caller tells "asleep and reusable"
   * from "gone".
   */
  active: boolean;
}

/** Options for {@link Inspector.getEntities}. */
export interface InspectorEntitiesOptions {
  /**
   * List the entities of every scene on the stack, bottom to top, instead of
   * only the active (top) scene. Default `false`.
   */
  allScenes?: boolean;
}

/** Backward-compatible scene stack summary. */
export interface SceneSnapshot {
  /** Inspector-assigned scene id — same value as `WorldSceneSnapshot.id`. */
  id: string;
  name: string;
  entityCount: number;
  paused: boolean;
}

/** Snapshot of a registered system. */
export interface SystemSnapshot {
  name: string;
  phase: string;
  priority: number;
  enabled: boolean;
}

/** Snapshot of error boundary state. */
export interface ErrorSnapshot {
  /**
   * Failures recorded via the error boundary, most recent last: system and
   * component update failures, plus developer callbacks (collision/event/
   * input/process handlers, scene lifecycle hooks, ...).
   */
  callbackErrors: CallbackErrorRecord[];
}

export interface ComponentStateSnapshot {
  type: string;
  state: unknown | null;
  /**
   * Namespaced, derived facets contributed by registered
   * {@link InspectorFacetContributor}s — e.g. the renderer publishes a `render`
   * facet (world-space bounds + visibility). Present only when at least one
   * contributor produced a facet for this component. Always computed live.
   */
  facets?: InspectorFacets;
}

/**
 * Open, augmentable map of namespaced Inspector facets. Core declares only the
 * index signature and stays agnostic of what any namespace means; a plugin that
 * registers an {@link InspectorFacetContributor} augments this interface via
 * `declare module "@yagejs/core"` to type its own key (the renderer adds
 * `render`, typed as its own `RenderFacetSnapshot`).
 */
export interface InspectorFacets {
  [namespace: string]: unknown;
}

/**
 * A plugin-registered contributor that augments component (and optionally
 * entity) snapshots with a namespaced facet derived from live runtime
 * state. This is how the renderer publishes rendered geometry without core
 * taking a dependency on, or knowing anything about, the renderer.
 *
 * Register via {@link Inspector.registerFacetContributor}. Mirrors the
 * contributor pattern used elsewhere in the engine (`DebugContributor`): the
 * owning plugin pushes capability in rather than core reaching out to grab it.
 */
export interface InspectorFacetContributor {
  /** Stable key the facet is attached under (e.g. `"render"`). */
  readonly namespace: string;
  /**
   * Facet for a single component, or `undefined`/`null` to contribute nothing.
   * Called once per component per snapshot. Throwing is tolerated (the facet is
   * simply omitted), but returning `undefined` is preferred.
   */
  inspectComponent(component: Component): unknown;
  /**
   * Optional entity-level facet, derived from the per-component facets this
   * contributor produced for the entity, in `add()` insertion order (including
   * `undefined` gaps for components that contributed nothing). Lets the owning
   * plugin decide how to surface one representative facet at the entity level —
   * e.g. the renderer picks the first painted component. Return
   * `undefined`/`null` to contribute no entity-level facet.
   */
  inspectEntity?(componentFacets: readonly unknown[]): unknown;
}

export interface WorldEntitySnapshot {
  id: string;
  name: string;
  key?: string;
  generation: number;
  pooled: boolean;
  type: string;
  parent: string | null;
  /**
   * `entity.isActive` — own activeness AND every ancestor's. Dormant entities
   * stay in the snapshot; they are out of queries and stop updating.
   */
  active: boolean;
  transform: {
    x: number;
    y: number;
    rotation: number;
    scaleX: number;
    scaleY: number;
  };
  components: ComponentStateSnapshot[];
  /**
   * Entity-level namespaced facets, each surfaced by the contributor that owns
   * the namespace (see {@link InspectorFacetContributor.inspectEntity}). For the
   * renderer's `render` namespace this is the first painted component's facet —
   * a convenience for the common single-sprite/text case. Read the per-component
   * facets on {@link ComponentStateSnapshot.facets} to inspect the rest.
   */
  facets?: InspectorFacets;
}

export interface UINodeSnapshot {
  id: string;
  type: string;
  /**
   * Yoga's computed box in pixels, relative to the parent node. Two surfaces
   * anchored to opposite screen corners report the same numbers, so this
   * cannot address a point on the canvas — read {@link UINodeSnapshot.bounds}
   * for that.
   */
  layout: { x: number; y: number; width: number; height: number };
  /**
   * The box the element is drawn in, in virtual-space pixels: the four
   * corners of its container's own layout box mapped out of the renderer and
   * through the canvas-to-virtual conversion, and the axis-aligned box around
   * them, rounded to a thousandth of a pixel so the same box reads the same
   * at any canvas size. A scaled or rotated element reports the box it
   * covers on screen. `null` when no renderer adapter is registered, or for
   * an element that owns no container.
   */
  bounds: { x: number; y: number; width: number; height: number } | null;
  children: UINodeSnapshot[];
  /**
   * The element's own interaction state, in the shape the element reports (a
   * button's focused, hovered, pressed and disabled flags). `null` for an
   * element that reports none and for the synthetic root of a scene with
   * several surfaces.
   */
  state: unknown | null;
}

export interface UITreeSnapshot {
  root: UINodeSnapshot;
}

export interface PhysicsSnapshot {
  elapsed: number;
  bodies: Array<{
    entityId: string;
    type: "dynamic" | "kinematic" | "static";
    position: { x: number; y: number };
    rotation: number;
    linvel: { x: number; y: number };
    angvel: number;
  }>;
  contacts: Array<{ a: string; b: string }>;
}

export interface EventLogEntry {
  frame: number;
  /**
   * `"bus"` for an `EventBus` emit, `"entity"` for an `entity.emit` (with
   * `targetId`), `"scene"` for a `scene.emit` (no `targetId`).
   */
  source: "bus" | "entity" | "scene";
  type: string;
  targetId?: string;
  /**
   * The emitted payload, cloned down to plain data. Class instances are stored
   * as a ref rather than a deep copy — an `Entity` as `{ id, name }`, a
   * `Component` as `{ component: "Health" }`, a `Scene` as `{ name }`, a `Vec2`
   * as `{ x, y }`, anything else as `{ _type: "ClassName" }` — so a payload
   * carrying a live engine object logs what the event is about instead of the
   * object graph reachable from it. Read a component's fields from the entity
   * snapshot, not from the log.
   */
  payload: unknown | null;
}

export interface WorldSceneSnapshot {
  id: string;
  elapsed: number;
  fixedElapsed: number;
  name: string;
  paused: boolean;
  timeScale: number;
  /**
   * `scene.timeScale` composed with active `SceneTime` requests
   * (freeze/slow-mo) — the default scale for non-excluded updates and
   * scene-wide consumers such as physics.
   */
  effectiveTimeScale: number;
  /** True while the effective scale is 0 (hitstop/freeze frame in force). */
  frozen: boolean;
  seed: number;
  entities: WorldEntitySnapshot[];
  ui: UITreeSnapshot | null;
  physics: PhysicsSnapshot;
  events: EventLogEntry[];
}

export interface CameraSnapshot {
  sceneId: string;
  sceneName: string;
  name: string | null;
  priority: number;
  position: { x: number; y: number };
  zoom: number;
  rotation: number;
}

/**
 * Per-pointer entry in {@link InputStateSnapshot.pointers}. Mirrors the runtime
 * `PointerInfo` shape from `@yagejs/input`. Touch pointers vanish from the
 * array once their last button releases; mouse pointers persist.
 */
export interface PointerSnapshot {
  /** `PointerEvent.pointerId`, or the synthetic id passed via `firePointer*`. */
  id: number;
  x: number;
  y: number;
  type: "mouse" | "pen" | "touch";
  isPrimary: boolean;
  buttons: number[];
  down: boolean;
}

export interface InputStateSnapshot {
  keys: string[];
  actions: string[];
  /**
   * Aggregate / primary-pointer view, retained for back-compat. `x` / `y` track
   * the primary pointer's screen position; `buttons` / `down` reflect the
   * any-pointer aggregate that drives the `MouseLeft`/`Middle`/`Right` action codes.
   *
   * For multi-touch state, read {@link InputStateSnapshot.pointers}.
   */
  mouse: {
    x: number;
    y: number;
    buttons: number[];
    down: boolean;
  };
  /** All currently-tracked pointers (one per active mouse, pen, or finger). */
  pointers: PointerSnapshot[];
  gamepad: {
    /** Currently-held gamepad codes (e.g. `"GamepadA"`, `"GamepadLT"`). */
    buttons: string[];
    /**
     * Axis state keyed by `${padIndex}:${axisName}` (axisName is a
     * `GamepadAxisKey` from `@yagejs/input`).
     */
    axes: Array<{ key: string; value: number }>;
  };
}

/** Host state as the Inspector reports it. An absent version reads as `null`. */
export interface HostSnapshot {
  info: {
    runtime: string;
    os: HostOS;
    appVersion: string | null;
    appBuild: string | null;
    runtimeVersion: string | null;
  };
  lifecycle: HostLifecycle;
  active: boolean;
  activeWhenUnfocused: boolean;
}

/** Full deterministic inspector snapshot. */
export interface EngineSnapshot {
  version: 1;
  frame: number;
  fixedStepIndex: number;
  interpolationAlpha: number;
  sceneStack: SceneSnapshot[];
  entityCount: number;
  systemCount: number;
  errors: ErrorSnapshot;
  scenes: WorldSceneSnapshot[];
  camera: CameraSnapshot | null;
  input: InputStateSnapshot;
}

export interface InspectorTimeController {
  readonly isFrozen: boolean;
  freeze(): void;
  thaw(): void;
  /** `dtMs` overrides the configured per-frame delta for this call only. */
  stepFrames(count: number, dtMs?: number): void;
  /** The renderer's drawing setting. Omit for a controller without drawing. */
  drawingEnabled?: boolean;
  /** Draw current state without stepping. Omit for a controller without drawing. */
  renderFrame?(): void;
  setDelta(ms: number): void;
}

/** Drawing during a batch or drive. `last` draws once after successful completion. */
export type InspectorRenderMode = "all" | "last" | "none";

/** Options shared by asynchronous Inspector steps and drive steps. */
export interface InspectorStepOptions {
  /** Simulated milliseconds per frame. Defaults to the clock's configured delta. */
  dtMs?: number;
  /** Omit to keep the renderer setting. `none` leaves drawing to an explicit capture or render. */
  render?: InspectorRenderMode;
}

/** Queries and controls for the engine clock. */
export interface InspectorTimeControl {
  freeze(): void;
  thaw(): void;
  step(frames?: number): void;
  setDelta(ms: number): void;
  isFrozen(): boolean;
  getFrame(): number;
  isAdvancing(withinMs?: number): boolean;
  stepUntil(
    predicate: () => boolean,
    opts?: InspectorDriveUntilOptions,
  ): Promise<number>;
  stepAsync(frames?: number, opts?: InspectorStepOptions): Promise<void>;
}

/** Exclusive clock control. Queries remain available after release. */
export interface InspectorTimeLease extends InspectorTimeControl {
  release(): void;
}

export interface InspectorTime extends InspectorTimeControl {
  acquire(): InspectorTimeLease;
  isOwned(): boolean;
}

/** Delta and drawing overrides for one `step` or `until` call. */
export type InspectorDriveStepOptions = InspectorStepOptions;

export interface InspectorDriveUntilOptions extends InspectorDriveStepOptions {
  /** Frames to try before giving up. Defaults to 600, i.e. 10s at 60fps. */
  maxFrames?: number;
}

/**
 * Synthetic input for a drive. The setters write input state and return; the
 * three that hold a key across frames issue those frames and are awaited.
 */
export interface InspectorDriveInput {
  keyDown(code: string): void;
  keyUp(code: string): void;
  mouseMove(x: number, y: number): void;
  mouseDown(button?: 0 | 1 | 2): void;
  mouseUp(button?: 0 | 1 | 2): void;
  pointerMove(x: number, y: number, opts?: InspectorPointerOpts): void;
  pointerDown(button?: 0 | 1 | 2, opts?: InspectorPointerOpts): void;
  pointerUp(button?: 0 | 1 | 2, opts?: { id?: number }): void;
  gamepadButton(code: string, pressed: boolean): void;
  gamepadAxis(side: InspectorGamepadAxisKey, value: number): void;
  /** Releases every synthetic key, pointer and pad input at once. */
  clearAll(): void;
  /**
   * Holds `codes` for the duration of `fn`, then restores what was held
   * before — including when `fn` throws — and resolves with whatever `fn`
   * returned. A code already down on entry is left alone at both ends, so
   * nested holds compose by lexical scope: an inner call that repeats one of
   * the outer call's codes does not drop it, and neither does a code a plain
   * `keyDown` is holding.
   */
  whileHolding<T>(codes: readonly string[], fn: () => Promise<T>): Promise<T>;
  /** Holds `code` for one frame unless told otherwise, then releases it. */
  tap(code: string, frames?: number): Promise<void>;
  hold(code: string, frames: number): Promise<void>;
  /**
   * Fires `name` once per frame for `frames` frames. Each frame is a fresh
   * one-frame pulse, so `isJustPressed` reads true on every one of them.
   */
  fireAction(name: string, frames?: number): Promise<void>;
}

/** The verbs {@link Inspector.drive} hands its callback. */
export interface InspectorDriveContext {
  /** Frames this drive has spent so far, counting frames issued any way. */
  readonly framesUsed: number;
  /** Advances `frames` frames, one at a time. */
  step(frames?: number, opts?: InspectorDriveStepOptions): Promise<void>;
  /**
   * Steps until `predicate` holds, resolving with the frames it took. Checks
   * before the first frame, and throws once `maxFrames` is spent.
   */
  until(
    predicate: () => boolean,
    opts?: InspectorDriveUntilOptions,
  ): Promise<number>;
  readonly input: InspectorDriveInput;
  /**
   * Clicks that reach `@yagejs/ui` elements, which {@link input} never does.
   * Dispatching spends no frame, so these are the same verbs
   * {@link Inspector.pointer} carries, handed through unchanged.
   */
  readonly pointer: Inspector["pointer"];
  readonly events: Inspector["events"];
  /** Screenshots into the result, resolving with a PNG data URL. */
  capture(label?: string): Promise<string>;
}

/** Options for {@link Inspector.drive}. */
export interface InspectorDriveOptions {
  /** Applies across the callback; a step's explicit option overrides it. Omit to keep the renderer setting. */
  render?: InspectorRenderMode;
  /**
   * Frames the whole run may spend before it ends with `ok: false` and
   * `timedOut: true`. Defaults to 10,000. Pass `Infinity` to disable the
   * budget.
   */
  maxFrames?: number;
}

/**
 * Engine state read at the moment a drive ended, captured before the drive's
 * cleanup releases synthetic input — so a key the callback left held still
 * shows up here.
 */
export interface DriveState {
  /** Keys held when the run ended. */
  readonly keys: readonly string[];
  readonly actions: readonly string[];
  /** The scene stack, from {@link Inspector.getSceneStack}. */
  readonly scenes: readonly SceneSnapshot[];
}

/** One screenshot a drive asked for. */
export interface InspectorDriveCapture {
  readonly label?: string | undefined;
  /** A `data:image/png;base64,...` URL. */
  readonly dataUrl: string;
}

export interface InspectorDriveOutcome {
  /** Frames the drive issued. */
  readonly framesUsed: number;
  readonly durationMs: number;
  readonly captures: readonly InspectorDriveCapture[];
  readonly state: DriveState;
}

/**
 * A failed drive always says why, so `error` (and `timedOut`) come with
 * `ok: false` and only there; the callback's return value comes with
 * `ok: true` and only there.
 */
export type InspectorDriveResult<T = void> =
  | (InspectorDriveOutcome & { readonly ok: true; readonly value: T })
  | (InspectorDriveOutcome & {
      readonly ok: false;
      readonly error: string;
      /** True when the failure is the `maxFrames` budget running out. */
      readonly timedOut: boolean;
    });

interface LoggedEvent {
  entry: EventLogEntry;
  sceneId: string | undefined;
}

interface EventWaiter {
  pattern: string | RegExp;
  source: EventLogEntry["source"] | undefined;
  withinFrames: number | undefined;
  deadlineFrame: number | undefined;
  resolve: (entry: EventLogEntry) => void;
  reject: (error: Error) => void;
}

/** Internal engine reference to avoid circular dependency with Engine class. */
interface EngineRef {
  readonly context: EngineContext;
  readonly scenes: SceneManager;
  readonly loop: GameLoop;
  readonly events?: EventBus<EngineEvents>;
}

/**
 * Programmatic runtime control and state queries for testing and debugging.
 * The engine does not create one: `DebugPlugin` or `InspectorPlugin` installs
 * it under `InspectorKey`, and `debug: true` exposes it as
 * `window.__yage__.inspector`.
 */
export class Inspector {
  private readonly engine: EngineRef;
  private readonly extensions = new Map<string, object>();
  private readonly facetContributors = new Map<
    string,
    InspectorFacetContributor
  >();
  private readonly sceneIds = new WeakMap<Scene, string>();
  private nextSceneId = 0;
  private timeController: InspectorTimeController | null = null;
  private eventLogEnabled = false;
  private eventCapacity = 500;
  /**
   * Ring buffer of recent events. `eventLogHead` points at the oldest slot;
   * a full ring contains exactly `eventCapacity` entries. We avoid `splice` to
   * keep `appendEvent` O(1) — the previous shift-on-overflow approach was
   * O(n) per event once the buffer was full.
   */
  private eventLog: LoggedEvent[] = [];
  private eventLogHead = 0;
  private eventWaiters = new Set<EventWaiter>();
  private detachBusTap: (() => void) | null = null;
  private readonly busEventObserver = (
    event: keyof EngineEvents,
    data: EngineEvents[keyof EngineEvents],
  ): void => {
    this.recordBusEvent(String(event), data);
  };

  private timeOwner: object | undefined;

  readonly time: InspectorTime = {
    ...this.createTimeControl(),
    acquire: () => this.acquireTime(),
    isOwned: () => this.timeOwner !== undefined,
  };

  private acquireTime(): InspectorTimeLease {
    this.requireTimeController();
    if (this.timeOwner)
      throw new Error("Inspector.time.acquire(): clock is already owned.");
    const owner = {};
    this.timeOwner = owner;
    let released = false;
    return {
      ...this.createTimeControl(owner),
      release: () => {
        if (released) return;
        released = true;
        this.timeOwner = undefined;
      },
    };
  }

  private assertTimeAccess(owner?: object): void {
    if (owner !== this.timeOwner) {
      throw new Error(
        owner
          ? "Inspector.time: lease has been released."
          : "Inspector.time: clock is already owned.",
      );
    }
  }

  private createTimeControl(owner?: object): InspectorTimeControl {
    const runAsync = async <T>(
      work: (time: InspectorTimeControl) => Promise<T>,
    ): Promise<T> => {
      this.assertTimeAccess(owner);
      if (owner) return work(control);
      const lease = this.acquireTime();
      try {
        return await work(lease);
      } finally {
        lease.release();
      }
    };
    const control: InspectorTimeControl = {
      freeze: (): void => {
        this.assertTimeAccess(owner);
        this.requireTimeController().freeze();
      },
      thaw: (): void => {
        this.assertTimeAccess(owner);
        this.requireTimeController().thaw();
      },
      step: (frames = 1): void => {
        this.assertTimeAccess(owner);
        this.assertNonNegativeInteger(frames, "Inspector.time.step(frames)");
        if (frames === 0) return;
        this.requireTimeController().stepFrames(frames);
      },
      setDelta: (ms: number): void => {
        this.assertTimeAccess(owner);
        this.assertPositiveDelta(ms, "Inspector.time.setDelta(ms)");
        this.requireTimeController().setDelta(ms);
      },
      isFrozen: (): boolean => this.timeController?.isFrozen ?? false,
      getFrame: (): number => this.engine.loop.frameCount,
      /**
       * True if a real `GameLoop.tick()` happened within the last `withinMs`
       * (default 250) milliseconds of wall-clock time. Independent of
       * `isFrozen()`: a frozen clock that isn't being stepped reads `false`
       * (nothing is ticking), but a manual `step`/`stepUntil`/`stepAsync` fires a
       * real tick, so this reads `true` for `withinMs` after one. A
       * stalled-but-not-frozen game — a hung `await`, a runaway synchronous loop —
       * also reads `false`, the case this method exists to tell apart from
       * "frozen on purpose".
       */
      isAdvancing: (withinMs = 250): boolean => {
        const lastTickAt = this.engine.loop.lastTickAt;
        if (lastTickAt === 0) return false;
        return performance.now() - lastTickAt <= withinMs;
      },
      /**
       * Advance frame-by-frame until `predicate()` returns true, yielding a real
       * macrotask between frames so async work parked on the microtask queue —
       * a scene transition's `await`, a dialogue runner's promise chain — gets a
       * chance to settle before the next frame steps. Checks `predicate` before
       * the first frame (resolves `0` if already satisfied) and after each
       * subsequent frame. Throws if `predicate` is still false after
       * `opts.maxFrames` (default 600, i.e. 10s at 60fps).
       */
      stepUntil: async (
        predicate: () => boolean,
        opts?: InspectorDriveUntilOptions,
      ): Promise<number> => {
        this.assertTimeAccess(owner);
        if (!owner) return runAsync((time) => time.stepUntil(predicate, opts));
        assertRenderMode(opts?.render);
        if (predicate()) return 0;
        const maxFrames = opts?.maxFrames ?? 600;
        this.assertNonNegativeInteger(
          maxFrames,
          "Inspector.time.stepUntil(maxFrames)",
        );
        if (opts?.dtMs !== undefined) {
          this.assertPositiveDelta(opts.dtMs, "Inspector.time.stepUntil(dtMs)");
        }
        const controller = this.requireTimeController();
        return this.withDrawing(controller, opts?.render, async () => {
          for (let frame = 1; frame <= maxFrames; frame++) {
            this.assertTimeAccess(owner);
            controller.stepFrames(1, opts?.dtMs);
            await yieldMacrotask();
            if (predicate()) {
              this.assertTimeAccess(owner);
              if (opts?.render === "last") controller.renderFrame?.();
              return frame;
            }
          }
          throw new Error(
            `Inspector.time.stepUntil(): predicate still false after ${maxFrames} frames.`,
          );
        });
      },
      /**
       * Advance a fixed number of frames, yielding a real macrotask between each
       * so the same async draining as {@link stepUntil} applies — for call sites
       * that already know how many frames they need.
       */
      stepAsync: async (
        frames = 1,
        opts?: InspectorStepOptions,
      ): Promise<void> => {
        this.assertTimeAccess(owner);
        if (!owner) return runAsync((time) => time.stepAsync(frames, opts));
        this.assertNonNegativeInteger(
          frames,
          "Inspector.time.stepAsync(frames)",
        );
        if (opts?.dtMs !== undefined) {
          this.assertPositiveDelta(opts.dtMs, "Inspector.time.stepAsync(dtMs)");
        }
        assertRenderMode(opts?.render);
        const controller = this.requireTimeController();
        return this.withDrawing(controller, opts?.render, async () => {
          for (let i = 0; i < frames; i++) {
            this.assertTimeAccess(owner);
            controller.stepFrames(1, opts?.dtMs);
            await yieldMacrotask();
          }
          this.assertTimeAccess(owner);
          if (frames > 0 && opts?.render === "last") controller.renderFrame?.();
        });
      },
    };
    return control;
  }

  private async withDrawing<T>(
    controller: InspectorTimeController,
    render: InspectorRenderMode | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    const enabled = controller.drawingEnabled;
    if (render === undefined || enabled === undefined) return work();
    controller.drawingEnabled = render === "all";
    try {
      return await work();
    } finally {
      controller.drawingEnabled = enabled;
    }
  }

  readonly input = {
    keyDown: (code: string): void => {
      this.requireInputManager().fireKeyDown(code);
    },
    keyUp: (code: string): void => {
      this.requireInputManager().fireKeyUp(code);
    },
    mouseMove: (x: number, y: number): void => {
      this.requireInputManager().firePointerMove(x, y);
    },
    mouseDown: (button: 0 | 1 | 2 = 0): void => {
      this.requireInputManager().firePointerDown(button);
    },
    mouseUp: (button: 0 | 1 | 2 = 0): void => {
      this.requireInputManager().firePointerUp(button);
    },
    /**
     * Inject a synthetic pointer-move with full pointer addressing. Pass `opts`
     * with `id` / `type: "touch"` to drive a specific finger; defaults match
     * the primary mouse pointer (same as `mouseMove`).
     */
    pointerMove: (x: number, y: number, opts?: InspectorPointerOpts): void => {
      this.requireInputManager().firePointerMove(x, y, opts);
    },
    /**
     * Inject a synthetic pointer-down. With `opts.id` and `opts.type: "touch"`
     * this drives a multi-touch contact, exercising `getPointers()`,
     * per-pointer event hooks, and the any-pointer aggregate for `MouseLeft`.
     */
    pointerDown: (button: 0 | 1 | 2 = 0, opts?: InspectorPointerOpts): void => {
      this.requireInputManager().firePointerDown(button, opts);
    },
    pointerUp: (button: 0 | 1 | 2 = 0, opts?: { id?: number }): void => {
      this.requireInputManager().firePointerUp(button, opts);
    },
    gamepadButton: (code: string, pressed: boolean): void => {
      this.requireInputManager().fireGamepadButton(code, pressed);
    },
    gamepadAxis: (side: InspectorGamepadAxisKey, value: number): void => {
      this.requireInputManager().fireGamepadAxis(side, value);
    },
    tap: (code: string, frames = 1): void => {
      this.assertNonNegativeInteger(frames, "Inspector.input.tap(frames)");
      const input = this.requireInputManager();
      input.fireKeyDown(code);
      try {
        this.time.step(frames);
      } finally {
        input.fireKeyUp(code);
      }
    },
    hold: (code: string, frames: number): void => {
      this.assertNonNegativeInteger(frames, "Inspector.input.hold(frames)");
      const input = this.requireInputManager();
      input.fireKeyDown(code);
      try {
        this.time.step(frames);
      } finally {
        input.fireKeyUp(code);
      }
    },
    fireAction: (name: string, frames = 1): void => {
      this.assertNonNegativeInteger(
        frames,
        "Inspector.input.fireAction(frames)",
      );
      const input = this.requireInputManager();
      for (let i = 0; i < frames; i++) {
        input.fireAction(name);
        this.time.step(1);
      }
    },
    clearAll: (): void => {
      this.requireInputManager().clearAll();
    },
  };

  /**
   * Pointer input that reaches `@yagejs/ui` primitives, by asking the
   * renderer to deliver real pointer events. The renderer's own event system
   * hit-tests and delivers them, so stacking order, a disabled button's
   * pointer mode and clipping all apply exactly as they do for a person
   * clicking.
   *
   * Distinct from {@link Inspector.input}, which writes `InputManager` state
   * and never reaches a user-interface element. The two also differ in
   * timing: a button's `onClick` has already run when a verb here returns,
   * because delivery is synchronous, while engine input state reflects the
   * press at the next frame's drain. Step one frame before asserting on
   * action state.
   *
   * Requires `RendererPlugin`. The four verbs that dispatch also require at
   * least one rendered frame; `hitTest` does not.
   *
   * These verbs drive one primary mouse pointer. A second finger, a touch or
   * a pen pointer is only reachable through {@link Inspector.input}, whose
   * verbs take a pointer id and type and write engine state without going
   * near the user interface.
   *
   * ```ts
   * const hit = inspector.pointer.click("entity-7:UISurface:0/2");
   * expect(hit.path.some((node) => node.type === "UIButton")).toBe(true);
   * ```
   */
  readonly pointer = {
    /** Resolves `target` and reports what is under it, dispatching nothing. */
    hitTest: (target: InspectorPointerTarget): InspectorPointerHit =>
      this.resolvePointerTarget(target, "hitTest").hit,
    /** Presses a mouse button, left unless `opts` says otherwise. */
    down: (
      target: InspectorPointerTarget,
      opts?: InspectorPointerButtonOpts,
    ): InspectorPointerHit =>
      this.dispatchPointer("down", "down", target, opts?.button ?? 0),
    /** Releases a mouse button, left unless `opts` says otherwise. */
    up: (
      target: InspectorPointerTarget,
      opts?: InspectorPointerButtonOpts,
    ): InspectorPointerHit =>
      this.dispatchPointer("up", "up", target, opts?.button ?? 0),
    /**
     * Moves the pointer, which drives hover state. Takes no button: a move
     * presses and releases nothing, and carries whichever buttons an earlier
     * {@link down} left held.
     */
    move: (target: InspectorPointerTarget): InspectorPointerHit =>
      this.dispatchPointer("move", "move", target),
    /**
     * Presses and releases at one point, which is what a `UIButton` requires
     * to run its `onClick`.
     */
    click: (
      target: InspectorPointerTarget,
      opts?: InspectorPointerButtonOpts,
    ): InspectorPointerHit => {
      const button = opts?.button ?? 0;
      this.assertPointerButton(button, "click");
      const resolved = this.resolvePointerTarget(target, "click");
      resolved.adapter.dispatchPointerEvent("down", resolved.point, button);
      resolved.adapter.dispatchPointerEvent("up", resolved.point, button);
      return resolved.hit;
    },
  };

  readonly events = {
    getLog: (): EventLogEntry[] =>
      this.iterateLog().map(({ entry }) => ({ ...entry })),
    clearLog: (): void => {
      this.eventLog.length = 0;
      this.eventLogHead = 0;
    },
    /**
     * Turn event-log recording on/off at runtime. Off means zero per-event
     * allocation: the EventBus tap detaches and `recordBusEvent` is never
     * called. `DebugConfig.eventLog` controls the startup default; this is
     * the runtime switch for toggling mid-session.
     */
    setEnabled: (enabled: boolean): void => {
      this.setEventLogEnabled(enabled);
    },
    isEnabled: (): boolean => this.eventLogEnabled,
    setCapacity: (n: number): void => {
      this.assertNonNegativeInteger(
        n,
        "Inspector.events.setCapacity(capacity)",
      );
      // `slice(-0)` is `slice(0)` (returns the whole array), so guard zero
      // explicitly — otherwise setCapacity(0) would leave stale entries.
      const ordered = n === 0 ? [] : this.iterateLog().slice(-n);
      this.eventCapacity = n;
      this.eventLog = ordered;
      this.eventLogHead = 0;
    },
    /**
     * Resolve the earliest retained match without consuming it, or wait for a
     * future match. Clear the log before an action to require a new event.
     * `withinFrames` expires after that many completed engine frames; events
     * on the deadline frame match first. Zero searches retained history only.
     * Disposing the Inspector or disabling the log rejects pending waits.
     */
    waitFor: (
      pattern: string | RegExp,
      options?: {
        withinFrames?: number;
        source?: EventLogEntry["source"];
      },
    ): Promise<EventLogEntry> => {
      const withinFrames = options?.withinFrames;
      if (
        withinFrames !== undefined &&
        (!Number.isInteger(withinFrames) || withinFrames < 0)
      ) {
        throw new Error(
          "Inspector.events.waitFor(withinFrames) requires a non-negative integer.",
        );
      }

      const existing = this.findMatchingEvent(pattern, options?.source);
      if (existing) return Promise.resolve(existing);
      if (withinFrames === 0)
        return Promise.reject(
          new Error("Inspector.events.waitFor() timed out after 0 frames."),
        );
      if (!this.eventLogEnabled)
        return Promise.reject(
          new Error("Inspector.events.waitFor(): event logging is disabled."),
        );

      return new Promise<EventLogEntry>((resolve, reject) => {
        const waiter: EventWaiter = {
          pattern,
          source: options?.source,
          withinFrames,
          deadlineFrame:
            withinFrames !== undefined
              ? this.time.getFrame() + withinFrames
              : undefined,
          resolve,
          reject,
        };
        this.eventWaiters.add(waiter);
      });
    },
  };

  readonly capture = {
    png: async (): Promise<Uint8Array> => {
      const base64 = await this.capture.pngBase64();
      return decodeBase64(base64);
    },
    dataURL: async (): Promise<string> => {
      const renderer = this.engine.context.tryResolve(RendererRuntimeKey);
      if (!renderer) {
        throw new Error(
          "Inspector.capture requires RendererPlugin to be active.",
        );
      }
      const canvas = renderer.captureCanvas();
      return canvas.toDataURL("image/png");
    },
    pngBase64: async (): Promise<string> => {
      const dataUrl = await this.capture.dataURL();
      const comma = dataUrl.indexOf(",");
      return comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
    },
  };

  constructor(engine: EngineRef) {
    this.engine = engine;
  }

  /**
   * Run `fn` against the running game with the clock held still and every
   * frame-advancing verb awaitable, then report what happened. The clock is
   * frozen for the duration and returned to the state it was in, and every
   * synthetic input is released afterwards. If a release hook throws, cleanup
   * stops with the clock frozen and its lease held, and the drive rejects.
   *
   * Nothing thrown by `fn` escapes: a throw is the result's `error`. Missing
   * `DebugPlugin` throws from the call itself, before anything runs.
   *
   * ```ts
   * const run = await inspector.drive(async ({ input, until }) => {
   *   input.keyDown("KeyD");
   *   const frames = await until(
   *     () => (inspector.getEntityPosition("player")?.x ?? 0) > 950,
   *   );
   *   return { frames };
   * });
   * ```
   *
   * The same callback body works as a `@yagejs-tools/lab` scenario `drive`,
   * which adds `scene`, `controls` and `expect` on top of these verbs.
   */
  drive<T = void>(
    fn: (ctx: InspectorDriveContext) => Promise<T> | T,
    opts?: InspectorDriveOptions,
  ): Promise<InspectorDriveResult<T>> {
    // Resolved here rather than inside the async body so a game without
    // DebugPlugin fails at the call instead of in a promise nobody awaited.
    if (opts?.maxFrames !== undefined) {
      assertDriveMaxFrames(opts.maxFrames, "Inspector.drive()");
    }
    assertRenderMode(opts?.render);
    return this.executeDrive(this.time.acquire(), fn, opts);
  }

  private async executeDrive<T>(
    controller: InspectorTimeLease,
    fn: (ctx: InspectorDriveContext) => Promise<T> | T,
    opts?: InspectorDriveOptions,
  ): Promise<InspectorDriveResult<T>> {
    const wasFrozen = controller.isFrozen();

    const captures: InspectorDriveCapture[] = [];
    const startFrame = this.time.getFrame();
    const startedAt = performance.now();
    const maxFrames = opts?.maxFrames ?? DEFAULT_DRIVE_MAX_FRAMES;
    const checkBudget = (): void => {
      if (
        Number.isFinite(maxFrames) &&
        this.time.getFrame() - startFrame >= maxFrames
      ) {
        throw new DriveBudgetExceededError(maxFrames);
      }
    };
    let error: string | undefined;
    let timedOut = false;
    let value!: T;
    let state!: DriveState;

    await this.withDrawing(
      this.requireTimeController(),
      opts?.render,
      async () => {
        try {
          if (!wasFrozen) controller.freeze();
          value = await fn(
            this.createDriveContext(
              controller,
              captures,
              startFrame,
              checkBudget,
            ),
          );
        } catch (thrown) {
          error = thrown instanceof Error ? thrown.message : String(thrown);
          timedOut = thrown instanceof DriveBudgetExceededError;
        } finally {
          // Snapshot held input before releasing it. Release callbacks run under
          // the drive's drawing policy too, so their target requests stay pending.
          state = this.captureDriveState();
          this.engine.context.tryResolve(InputManagerRuntimeKey)?.clearAll();
        }
        if (
          error === undefined &&
          opts?.render === "last" &&
          this.time.getFrame() > startFrame
        ) {
          try {
            this.requireTimeController().renderFrame?.();
          } catch (thrown) {
            error = thrown instanceof Error ? thrown.message : String(thrown);
          }
        }
      },
    );
    // A failing input-release hook ends cleanup with the clock still owned.
    if (!wasFrozen) controller.thaw();
    controller.release();

    const outcome: InspectorDriveOutcome = {
      framesUsed: this.time.getFrame() - startFrame,
      durationMs: performance.now() - startedAt,
      captures,
      state,
    };
    return error === undefined
      ? { ...outcome, ok: true, value }
      : { ...outcome, ok: false, error, timedOut };
  }

  /** State read at the moment a drive ends, before its cleanup runs. */
  private captureDriveState(): DriveState {
    const input = this.getInputState();
    return {
      keys: input.keys,
      actions: input.actions,
      scenes: this.getSceneStack(),
    };
  }

  /**
   * The verbs a drive runs on. Frame-advancing calls go through
   * `time.stepAsync`, which yields a real macrotask between frames, so a
   * sequence crossing a scene transition or any other promise chain advances
   * instead of stalling on work parked in the microtask queue.
   */
  private createDriveContext(
    time: InspectorTimeLease,
    captures: InspectorDriveCapture[],
    startFrame: number,
    checkBudget: () => void,
  ): InspectorDriveContext {
    const step = (
      frames = 1,
      opts?: InspectorDriveStepOptions,
    ): Promise<void> => {
      checkBudget();
      return time.stepAsync(frames, opts);
    };

    const until = (
      predicate: () => boolean,
      opts?: InspectorDriveUntilOptions,
    ): Promise<number> => {
      checkBudget();
      return time.stepUntil(predicate, opts);
    };

    const hold = async (code: string, frames: number): Promise<void> => {
      this.assertNonNegativeInteger(
        frames,
        "Inspector.drive input.hold(frames)",
      );
      const input = this.requireInputManager();
      input.fireKeyDown(code);
      try {
        await step(frames);
      } finally {
        input.fireKeyUp(code);
      }
    };

    const keyDown = (code: string): void => {
      this.input.keyDown(code);
    };
    const keyUp = (code: string): void => {
      this.input.keyUp(code);
    };

    const input: InspectorDriveInput = {
      keyDown,
      keyUp,
      mouseMove: (x, y) => {
        this.input.mouseMove(x, y);
      },
      mouseDown: (button) => {
        this.input.mouseDown(button);
      },
      mouseUp: (button) => {
        this.input.mouseUp(button);
      },
      pointerMove: (x, y, opts) => {
        this.input.pointerMove(x, y, opts);
      },
      pointerDown: (button, opts) => {
        this.input.pointerDown(button, opts);
      },
      pointerUp: (button, opts) => {
        this.input.pointerUp(button, opts);
      },
      gamepadButton: (code, pressed) => {
        this.input.gamepadButton(code, pressed);
      },
      gamepadAxis: (side, value) => {
        this.input.gamepadAxis(side, value);
      },
      clearAll: () => {
        this.input.clearAll();
      },
      whileHolding: (codes, fn) =>
        driveWhileHolding(
          { keyDown, keyUp, heldKeys: () => this.getInputState().keys },
          codes,
          fn,
        ),
      tap: (code, frames = 1) => hold(code, frames),
      hold,
      fireAction: async (name, frames = 1) => {
        this.assertNonNegativeInteger(
          frames,
          "Inspector.drive input.fireAction(frames)",
        );
        const manager = this.requireInputManager();
        for (let i = 0; i < frames; i++) {
          manager.fireAction(name);
          await step(1);
        }
      },
    };

    return {
      get framesUsed() {
        return driveFramesUsed(() => time.getFrame(), startFrame);
      },
      step,
      until,
      input,
      pointer: this.pointer,
      events: this.events,
      capture: async (label) => {
        // A data URL rather than `capture.png()`'s bytes: it reads out of the
        // page as a string and goes straight into an `<img>`.
        const dataUrl = await this.capture.dataURL();
        captures.push({ label, dataUrl });
        return dataUrl;
      },
    };
  }

  /** Register a namespaced extension API for plugin-specific debug helpers. */
  addExtension<T extends object>(namespace: string, api: T): T {
    this.assertNonEmptyString(namespace, "Inspector.addExtension(namespace)");
    if (!api || typeof api !== "object") {
      throw new Error("Inspector.addExtension(api) requires an object.");
    }
    if (this.extensions.has(namespace)) {
      throw new Error(
        `Inspector.addExtension(): namespace "${namespace}" is already registered.`,
      );
    }
    this.extensions.set(namespace, api);
    return api;
  }

  /** Look up a previously registered extension API by namespace. */
  getExtension<T extends object>(namespace: string): T | undefined {
    this.assertNonEmptyString(namespace, "Inspector.getExtension(namespace)");
    return this.extensions.get(namespace) as T | undefined;
  }

  /** Remove a previously registered extension namespace. */
  removeExtension(namespace: string): void {
    this.assertNonEmptyString(
      namespace,
      "Inspector.removeExtension(namespace)",
    );
    this.extensions.delete(namespace);
  }

  /**
   * Register an {@link InspectorFacetContributor} so a plugin can augment
   * component/entity snapshots with a namespaced facet (e.g. the renderer's
   * `render` geometry). Returns an unregister function; call it on plugin
   * teardown. Re-registering a namespace replaces the prior contributor.
   */
  registerFacetContributor(contributor: InspectorFacetContributor): () => void {
    this.assertNonEmptyString(
      contributor.namespace,
      "Inspector.registerFacetContributor(namespace)",
    );
    this.facetContributors.set(contributor.namespace, contributor);
    return () => {
      if (this.facetContributors.get(contributor.namespace) === contributor) {
        this.facetContributors.delete(contributor.namespace);
      }
    };
  }

  /**
   * Read one plugin-owned facet without reflecting component state or taking a
   * scene snapshot. Missing contributors and unavailable facets return undefined.
   * Uses the same contributor and failure policy as snapshot().
   */
  getComponentFacet<K extends keyof InspectorFacets & string>(
    component: Component,
    namespace: K,
  ): InspectorFacets[K] | undefined {
    const contributor = this.facetContributors.get(namespace);
    return contributor
      ? (tryInspectComponentFacet(contributor, component) as
          | InspectorFacets[K]
          | undefined)
      : undefined;
  }

  /** Full deterministic state snapshot (stable ordering, serializable). */
  snapshot(): EngineSnapshot {
    const scenes = this.engine.scenes.all.map((scene) =>
      this.sceneToWorldSnapshot(scene),
    );
    return {
      version: 1,
      frame: this.time.getFrame(),
      fixedStepIndex:
        this.engine.context.tryResolve(SystemSchedulerKey)?.fixedStepIndex ?? 0,
      interpolationAlpha: this.engine.loop.interpolationAlpha,
      sceneStack: this.getSceneStack(),
      entityCount: this.getEntityCount(),
      systemCount: this.getSystems().length,
      errors: this.getErrors(),
      scenes,
      camera: this.buildCameraSnapshot(),
      input: this.buildInputSnapshot(),
    };
  }

  /** Stable JSON form of {@link snapshot}. */
  snapshotJSON(): string {
    return stableStringify(this.snapshot());
  }

  /**
   * Snapshot one scene by its public `scene.name` or its inspector-assigned
   * id (`snapshot().scenes[].id`). Name is tried first. If more than one
   * active scene shares that name, throws rather than guessing — pass the id
   * instead. Falls back to an id match when no scene has that name.
   */
  snapshotScene(nameOrId: string): WorldSceneSnapshot {
    const byName = this.engine.scenes.all.filter(
      (candidate) => candidate.name === nameOrId,
    );
    if (byName.length > 1) {
      throw new Error(
        `Inspector.snapshotScene(): "${nameOrId}" matches ${byName.length} active scenes; ` +
          `use the scene id from snapshot().scenes[].id instead.`,
      );
    }
    const scene =
      byName[0] ??
      this.engine.scenes.all.find(
        (candidate) => this.getSceneId(candidate) === nameOrId,
      );
    if (!scene) {
      throw new Error(
        `Inspector.snapshotScene(): unknown scene name or id "${nameOrId}".`,
      );
    }
    return this.sceneToWorldSnapshot(scene);
  }

  /**
   * Find one entity by name or by `entity.id`. A name matches the first
   * active entity of the active scene. An id (a number, or the string form
   * `snapshot()` and the event log use) reaches any entity on the scene
   * stack, dormant and inactive included, destroyed excluded. A string is
   * tried as a name first, so a name wins over an id with the same spelling.
   */
  getEntity(nameOrId: string | number): EntitySnapshot | undefined {
    const entity = this.resolveEntity(nameOrId);
    if (!entity) return undefined;
    return this.entityToQuerySnapshot(entity, entity.scene);
  }

  /**
   * Get entity position (from Transform component), addressing the entity by
   * name or by `entity.id`.
   */
  getEntityPosition(
    nameOrId: string | number,
  ): { x: number; y: number } | undefined {
    const entity = this.resolveEntity(nameOrId);
    if (!entity) return undefined;
    const transform = this.getTransform(entity);
    if (!transform) return undefined;
    return { x: transform.position.x, y: transform.position.y };
  }

  /**
   * Check if an entity has a component by class name string. The entity is
   * addressed by name or by `entity.id`.
   */
  hasComponent(nameOrId: string | number, componentClass: string): boolean {
    return this.resolveComponent(nameOrId, componentClass) !== undefined;
  }

  /**
   * Get inspectable component data by class name string. The entity is
   * addressed by name or by `entity.id`, so several same-named entities are
   * individually readable.
   */
  getComponentData(nameOrId: string | number, componentClass: string): unknown {
    const comp = this.resolveComponent(nameOrId, componentClass);
    if (!comp) return undefined;
    return this.reflectComponentState(comp);
  }

  /**
   * Get the entities of the active (top) scene as lightweight snapshots,
   * dormant ones included, destroyed excluded. With `allScenes: true`, list
   * every scene on the stack, bottom to top, so entities of a paused scene
   * under an overlay are visible too; each snapshot's `sceneId` tells them
   * apart.
   */
  getEntities(options?: InspectorEntitiesOptions): EntitySnapshot[] {
    const active = this.engine.scenes.active;
    const scenes = options?.allScenes
      ? this.engine.scenes.all
      : active
        ? [active]
        : [];
    const result: EntitySnapshot[] = [];
    for (const scene of scenes) {
      for (const entity of scene.getEntities()) {
        if (!entity.isDestroyed) {
          result.push(this.entityToQuerySnapshot(entity, scene));
        }
      }
    }
    return result;
  }

  /** Get current input state (keys, pointers, gamepad). */
  getInputState(): InputStateSnapshot {
    return this.buildInputSnapshot();
  }

  /** Get scene stack info. */
  getSceneStack(): SceneSnapshot[] {
    return this.engine.scenes.all.map((scene) => ({
      id: this.getSceneId(scene),
      name: scene.name,
      entityCount: [...scene.getEntities()].filter(
        (entity) => !entity.isDestroyed,
      ).length,
      paused: scene.isPaused,
    }));
  }

  /** Get active system info. */
  getSystems(): SystemSnapshot[] {
    const scheduler = this.engine.context.tryResolve(SystemSchedulerKey);
    if (!scheduler) return [];
    return scheduler.getAllSystems().map((sys) => ({
      name: sys.constructor.name,
      phase: sys.phase,
      priority: sys.priority,
      enabled: sys.enabled,
    }));
  }

  /**
   * Which application runs the game, and whether it is active, visible and
   * focused. Left out of {@link snapshot}: focus depends on the machine's
   * windows, so it is not comparable between runs.
   */
  getHost(): HostSnapshot {
    const host = this.engine.context.resolve(HostKey);
    const info = host.info;
    return {
      info: {
        runtime: info.runtime,
        os: info.os,
        appVersion: info.appVersion ?? null,
        appBuild: info.appBuild ?? null,
        runtimeVersion: info.runtimeVersion ?? null,
      },
      lifecycle: { ...host.lifecycle },
      active: host.active,
      activeWhenUnfocused: host.activeWhenUnfocused,
    };
  }

  /** Get recorded failures from the error boundary. */
  getErrors(): ErrorSnapshot {
    const boundary = this.engine.context.tryResolve(ErrorBoundaryKey);
    if (!boundary) return { callbackErrors: [] };
    return { callbackErrors: [...boundary.getCallbackErrors()] };
  }

  /**
   * Reseed every scene RNG on the stack and every one created later. Same as
   * `engine.sceneRandom.setSeed(seed)`, which game code calls without going
   * through the Inspector.
   */
  setSeed(seed: number): void {
    this.engine.context.resolve(SceneRandomSourceKey).setSeed(seed);
  }

  /** @internal DebugPlugin attaches the frozen-time controller through this hook. */
  attachTimeController(controller: InspectorTimeController): void {
    this.timeController = controller;
  }

  /** @internal Clear a previously attached time controller. */
  detachTimeController(controller?: InspectorTimeController): void {
    if (!controller || this.timeController === controller) {
      this.timeController = null;
    }
  }

  /** @internal Enable or disable event log recording. */
  setEventLogEnabled(enabled: boolean): void {
    if (this.eventLogEnabled === enabled) return;
    this.eventLogEnabled = enabled;

    if (enabled) {
      if (!this.detachBusTap && this.engine.events?.tap) {
        this.detachBusTap = this.engine.events.tap(this.busEventObserver);
      }
    } else {
      this.rejectEventWaiters(
        "Inspector.events.waitFor(): event logging is disabled.",
      );
      this.detachBusTap?.();
      this.detachBusTap = null;
    }

    for (const scene of this.engine.scenes.all) {
      if (enabled) {
        this.attachSceneEventObserver(scene);
      } else {
        this.detachSceneEventObserver(scene);
      }
    }
  }

  /** @internal Install token-event observation for one scene. No-op if disabled. */
  attachSceneEventObserver(scene: Scene): void {
    if (!this.eventLogEnabled) return;
    scene._setTokenEventObserver((eventName, data, entity) => {
      this.recordTokenEvent(scene, eventName, data, entity);
    });
  }

  /** @internal Clear token-event observation for one scene. */
  detachSceneEventObserver(scene: Scene): void {
    scene._setTokenEventObserver(undefined);
  }

  /**
   * @internal Scene observers forward token events through this method:
   * `entity` is the emitting entity for a bubbled `entity.emit`, `undefined`
   * for a `scene.emit`.
   */
  recordTokenEvent(
    scene: Scene,
    eventName: string,
    data: unknown,
    entity: Entity | undefined,
  ): void {
    if (!this.eventLogEnabled) return;
    this.appendEvent(
      {
        frame: this.time.getFrame(),
        source: entity ? "entity" : "scene",
        type: eventName,
        ...(entity ? { targetId: String(entity.id) } : {}),
        payload: serializeEventPayload(data),
      },
      this.getSceneId(scene),
    );
  }

  /** @internal The installer's teardown releases the event-bus tap through this hook. */
  dispose(): void {
    this.rejectEventWaiters(
      "Inspector.events.waitFor(): Inspector was disposed.",
    );
    this.detachBusTap?.();
    this.detachBusTap = null;
    for (const scene of this.engine.scenes.all) {
      scene._setTokenEventObserver(undefined);
    }
    this.extensions.clear();
    this.facetContributors.clear();
  }

  private requireTimeController(): InspectorTimeController {
    if (!this.timeController) {
      throw new Error("Inspector.time requires DebugPlugin to be active.");
    }
    return this.timeController;
  }

  private requireInputManager(): InputManagerLike {
    const input = this.engine.context.tryResolve(InputManagerRuntimeKey);
    if (!input) {
      throw new Error("Inspector.input requires InputPlugin to be active.");
    }
    return input;
  }

  private recordBusEvent(type: string, data: unknown): void {
    if (!this.eventLogEnabled) return;
    this.appendEvent(
      {
        frame: this.time.getFrame(),
        source: "bus",
        type,
        payload: serializeEventPayload(data),
      },
      this.inferSceneIdFromPayload(data),
    );
  }

  private appendEvent(entry: EventLogEntry, sceneId: string | undefined): void {
    if (this.eventCapacity === 0) {
      this.flushMatchingWaiter(entry);
      return;
    }
    const logged: LoggedEvent = { entry, sceneId };
    if (this.eventLog.length < this.eventCapacity) {
      this.eventLog.push(logged);
    } else {
      // Ring full: overwrite the oldest slot in O(1) and advance the head.
      this.eventLog[this.eventLogHead] = logged;
      this.eventLogHead = (this.eventLogHead + 1) % this.eventCapacity;
    }
    this.flushMatchingWaiter(entry);
  }

  private rejectEventWaiters(message: string): void {
    for (const waiter of this.eventWaiters) waiter.reject(new Error(message));
    this.eventWaiters.clear();
  }

  /** @internal Expire unmatched waiters after the frame's events and destruction. */
  _completeFrame(): void {
    if (this.eventWaiters.size === 0) return;
    const frame = this.time.getFrame();
    for (const waiter of [...this.eventWaiters]) {
      if (waiter.deadlineFrame !== undefined && frame >= waiter.deadlineFrame) {
        this.eventWaiters.delete(waiter);
        waiter.reject(
          new Error(
            `Inspector.events.waitFor() timed out after ${waiter.withinFrames} frames.`,
          ),
        );
      }
    }
  }

  /** Resolve any waiter that matches the just-appended entry. */
  private flushMatchingWaiter(entry: EventLogEntry): void {
    if (this.eventWaiters.size === 0) return;
    for (const waiter of [...this.eventWaiters]) {
      if (this.eventMatches(entry, waiter.pattern, waiter.source)) {
        this.eventWaiters.delete(waiter);
        waiter.resolve(entry);
      }
    }
  }

  /**
   * Walk the ring buffer in chronological order. We avoid materializing the
   * ordered array on every event append; instead, every consumer that needs
   * order calls this helper.
   */
  private iterateLog(): LoggedEvent[] {
    if (this.eventLog.length < this.eventCapacity || this.eventLogHead === 0) {
      return this.eventLog;
    }
    return [
      ...this.eventLog.slice(this.eventLogHead),
      ...this.eventLog.slice(0, this.eventLogHead),
    ];
  }

  private findMatchingEvent(
    pattern: string | RegExp,
    source: EventLogEntry["source"] | undefined,
  ): EventLogEntry | undefined {
    for (const { entry } of this.iterateLog()) {
      if (this.eventMatches(entry, pattern, source)) {
        return { ...entry };
      }
    }
    return undefined;
  }

  private eventMatches(
    entry: EventLogEntry,
    pattern: string | RegExp,
    source: EventLogEntry["source"] | undefined,
  ): boolean {
    if (source && entry.source !== source) return false;
    return typeof pattern === "string"
      ? entry.type === pattern
      : new RegExp(pattern.source, pattern.flags).test(entry.type);
  }

  private sceneToWorldSnapshot(scene: Scene): WorldSceneSnapshot {
    const random = scene._resolveScoped(RandomKey);
    const time = scene.tryResolveScoped(SceneTimeKey);
    const physicsManager = this.engine.context.tryResolve(
      PhysicsWorldManagerRuntimeKey,
    );
    return {
      id: this.getSceneId(scene),
      elapsed: time?.elapsed ?? 0,
      fixedElapsed: time?.fixedElapsed ?? 0,
      name: scene.name,
      paused: scene.isPaused,
      timeScale: scene.timeScale,
      effectiveTimeScale: time?.effectiveScale ?? scene.timeScale,
      frozen: time?.isFrozen ?? scene.timeScale === 0,
      seed: random?.getSeed() ?? 0,
      entities: this.getSceneEntities(scene),
      ui: this.buildUISnapshot(scene),
      physics: physicsManager?.getContext(scene)?.world.snapshot() ?? {
        elapsed: 0,
        bodies: [],
        contacts: [],
      },
      events: this.getSceneEvents(scene),
    };
  }

  private getSceneEntities(scene: Scene): WorldEntitySnapshot[] {
    return [...scene.getEntities()]
      .filter((entity) => !entity.isDestroyed)
      .sort((a, b) => a.id - b.id)
      .map((entity) => this.entityToWorldSnapshot(entity));
  }

  private entityToWorldSnapshot(entity: Entity): WorldEntitySnapshot {
    const transform = entity.has(Transform) ? entity.get(Transform) : undefined;
    const worldPosition = transform?.worldPosition;
    const worldScale = transform?.worldScale;
    const contributors = [...this.facetContributors.values()];
    // Per-namespace, ordered list of the facets each contributor produced for
    // this entity's components — fed to `inspectEntity` so the owning plugin can
    // surface one representative facet at the entity level. Built in component
    // insertion order (the order the entity `add()`ed them).
    const facetsByNamespace = new Map<string, unknown[]>();
    // Snapshot components in their insertion order first, then sort a copy for
    // stable output. Entity-level facets are derived from the insertion-order
    // pass below so a contributor's "first such component" pick is deliberate,
    // not an accident of where the class name happens to sort.
    const insertionOrder = [...entity.getAll()].map((component) =>
      this.componentToSnapshot(component, contributors, facetsByNamespace),
    );
    const components = [...insertionOrder].sort((a, b) =>
      a.type < b.type ? -1 : a.type > b.type ? 1 : 0,
    );

    const snapshot: WorldEntitySnapshot = {
      id: String(entity.id),
      name: entity.name,
      ...(entity.key === undefined ? {} : { key: entity.key }),
      generation: entity.generation,
      pooled: entity.isPooled,
      type: entity.constructor.name,
      parent: entity.parent ? String(entity.parent.id) : null,
      active: entity.isActive,
      transform: {
        x: worldPosition?.x ?? 0,
        y: worldPosition?.y ?? 0,
        rotation: transform?.worldRotation ?? 0,
        scaleX: worldScale?.x ?? 1,
        scaleY: worldScale?.y ?? 1,
      },
      components,
    };
    const entityFacets = this.collectEntityFacets(
      contributors,
      facetsByNamespace,
    );
    if (entityFacets) snapshot.facets = entityFacets;
    return snapshot;
  }

  private componentToSnapshot(
    component: Component,
    contributors: readonly InspectorFacetContributor[],
    facetsByNamespace: Map<string, unknown[]>,
  ): ComponentStateSnapshot {
    const snapshot: ComponentStateSnapshot = {
      type: component.constructor.name,
      state: this.reflectComponentState(component),
    };
    let facets: Record<string, unknown> | undefined;
    for (const contributor of contributors) {
      const facet = tryInspectComponentFacet(contributor, component);
      let list = facetsByNamespace.get(contributor.namespace);
      if (!list) {
        list = [];
        facetsByNamespace.set(contributor.namespace, list);
      }
      list.push(facet);
      if (facet !== undefined) {
        (facets ??= {})[contributor.namespace] = facet;
      }
    }
    if (facets) snapshot.facets = facets;
    return snapshot;
  }

  /**
   * Reflect a component's public state from own properties and getters. Each
   * field is cloned on its own. Engine and foreign objects nested inside a
   * field are stored as the compact refs the event log uses (see
   * {@link summarizeInstance}): an array of pixi display objects reads as
   * `[{ _type: "Sprite" }]` instead of dragging `parent` back-references in,
   * and a plain-object field holding an entity reads as `{ id, name }`. A
   * field that still cannot be cloned (a cycle through plain objects) drops
   * on its own instead of blanking every other field with it. A field whose
   * value is `undefined` is left out, as a JSON round trip would leave it out.
   */
  private reflectComponentState(component: Component): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      this.collectComponentState(component),
    )) {
      const cloned = safeClone(value, summarizeInstance);
      if (cloned === undefined) continue;
      result[key] = cloned;
    }
    return result;
  }

  /**
   * Ask each contributor with an `inspectEntity` hook for its entity-level
   * facet, derived from the per-component facets gathered during the component
   * pass. Returns `undefined` when no contributor surfaced anything.
   */
  private collectEntityFacets(
    contributors: readonly InspectorFacetContributor[],
    facetsByNamespace: Map<string, unknown[]>,
  ): Record<string, unknown> | undefined {
    let facets: Record<string, unknown> | undefined;
    for (const contributor of contributors) {
      if (!contributor.inspectEntity) continue;
      const list = facetsByNamespace.get(contributor.namespace) ?? [];
      let facet: unknown;
      try {
        facet = contributor.inspectEntity(list);
      } catch {
        facet = undefined;
      }
      if (facet !== undefined && facet !== null) {
        (facets ??= {})[contributor.namespace] = facet;
      }
    }
    return facets;
  }

  /**
   * Every `UISurface` root in the scene, each with the id the snapshot and the
   * pointer verbs both address it by. Matched by class name plus a `root`
   * field, so core imports nothing from `@yagejs/ui`.
   */
  private getUISurfaceRoots(
    scene: Scene,
  ): Array<{ root: UIElementLike; id: string }> {
    return [...scene.getEntities()]
      .filter((entity) => !entity.isDestroyed)
      .flatMap((entity) =>
        [...entity.getAll()]
          .filter(
            (component) =>
              component.constructor.name === "UISurface" &&
              "root" in (component as object),
          )
          .map((component, index) => ({
            root: (component as Component & { root: UIElementLike }).root,
            id: `entity-${entity.id}:UISurface:${index}`,
          })),
      );
  }

  private buildUISnapshot(scene: Scene): UITreeSnapshot | null {
    const adapter = this.engine.context.tryResolve(RendererAdapterKey);
    const roots = this.getUISurfaceRoots(scene).map(({ root, id }) =>
      this.buildUINodeSnapshot(root, id, adapter),
    );

    if (roots.length === 0) return null;
    if (roots.length === 1) {
      return { root: roots[0]! };
    }

    return {
      root: {
        id: `${this.getSceneId(scene)}:ui`,
        type: "UIRoot",
        layout: { x: 0, y: 0, width: 0, height: 0 },
        bounds: null,
        children: roots,
        state: null,
      },
    };
  }

  private buildUINodeSnapshot(
    node: UIElementLike,
    id: string,
    adapter: RendererAdapter | undefined,
  ): UINodeSnapshot {
    const layout = node.yogaNode?.getComputedLayout();
    const children = (node.children ?? []).map((child, index) =>
      this.buildUINodeSnapshot(child, `${id}/${index}`, adapter),
    );
    const size = {
      width: layout?.width ?? 0,
      height: layout?.height ?? 0,
    };
    const corners = this.projectUICorners(node, size, adapter);
    return {
      id,
      type: node.constructor.name,
      layout: {
        x: layout?.left ?? 0,
        y: layout?.top ?? 0,
        ...size,
      },
      bounds: corners && boundsAround(corners),
      children,
      state: node._inspectState?.() ?? null,
    };
  }

  /**
   * Maps the four corners of the element's local box, `(0, 0)`, `(w, 0)`,
   * `(0, h)` and `(w, h)`, out of the renderer and into virtual space. An
   * adapter without `canvasToVirtual` reports canvas CSS pixels, which the
   * {@link RendererAdapter} contract says equal virtual pixels only while the
   * canvas is at its virtual size.
   */
  private projectUICorners(
    node: UIElementLike,
    size: { width: number; height: number },
    adapter: RendererAdapter | undefined,
  ): { x: number; y: number }[] | null {
    const displayObject = node.displayObject;
    if (!adapter || !displayObject) return null;
    return [
      { x: 0, y: 0 },
      { x: size.width, y: 0 },
      { x: 0, y: size.height },
      { x: size.width, y: size.height },
    ].map((corner) => {
      const canvas = displayObject.toGlobal(corner);
      return adapter.canvasToVirtual?.(canvas.x, canvas.y) ?? canvas;
    });
  }

  /**
   * Every user-interface element in the scene stack, flattened, each carrying
   * the id the snapshot gives it. Both lookups the pointer verbs need come
   * from this one walk: an id to a point, and a hit container back to an id.
   */
  private buildUIIndex(adapter: PointerCapableAdapter): UIIndexEntry[] {
    const entries: UIIndexEntry[] = [];
    const visit = (node: UIElementLike, id: string): void => {
      const layout = node.yogaNode?.getComputedLayout();
      const corners = this.projectUICorners(
        node,
        { width: layout?.width ?? 0, height: layout?.height ?? 0 },
        adapter,
      );
      entries.push({
        id,
        type: node.constructor.name,
        bounds: corners && boundsAround(corners),
        drawnWithArea: corners !== null && spansArea(corners),
        displayObject: node.displayObject,
      });
      for (const [index, child] of (node.children ?? []).entries()) {
        visit(child, `${id}/${index}`);
      }
    };
    for (const scene of this.engine.scenes.all) {
      for (const { root, id } of this.getUISurfaceRoots(scene)) visit(root, id);
    }
    return entries;
  }

  /**
   * The adapter the pointer verbs need: it converts the bounds they aim by,
   * reports what a point hits, and delivers the event.
   */
  private requirePointerAdapter(call: string): PointerCapableAdapter {
    const adapter = this.engine.context.tryResolve(RendererAdapterKey);
    if (!adapter) {
      throw new Error(
        `Inspector.pointer.${call}() requires RendererPlugin to be active.`,
      );
    }
    const missing = POINTER_ADAPTER_MEMBERS.filter((name) => !adapter[name]);
    if (missing.length > 0) {
      throw new Error(
        `Inspector.pointer.${call}(): the registered renderer adapter implements no ${missing.join(
          " and no ",
        )}. The pointer verbs need ${POINTER_ADAPTER_MEMBERS.join(
          ", ",
        )}; RendererPlugin implements all three.`,
      );
    }
    return adapter as PointerCapableAdapter;
  }

  private resolvePointerTarget(
    target: InspectorPointerTarget,
    call: string,
  ): ResolvedPointerTarget {
    if (typeof target !== "string") {
      this.assertFinitePointerCoordinate(target.x, "x", call);
      this.assertFinitePointerCoordinate(target.y, "y", call);
    }
    const adapter = this.requirePointerAdapter(call);
    const index = this.buildUIIndex(adapter);
    const point =
      typeof target === "string"
        ? this.pointerTargetCentre(target, call, index)
        : { x: target.x, y: target.y };
    const found = adapter.hitTestUIPath(point.x, point.y);
    return {
      adapter,
      point,
      hit: this.describePointerHit(point, found, index),
    };
  }

  private pointerTargetCentre(
    id: string,
    call: string,
    index: readonly UIIndexEntry[],
  ): { x: number; y: number } {
    const entry = index.find((candidate) => candidate.id === id);
    if (!entry) {
      throw new Error(
        `Inspector.pointer.${call}(): no UI node with id "${id}". Read the ids from inspector.snapshot().scenes[].ui. A scene holding several surfaces is reported under a wrapper node that owns no element and cannot be clicked; aim at one of its children.`,
      );
    }
    if (!entry.bounds) {
      throw new Error(
        `Inspector.pointer.${call}(): UI node "${id}" has no bounds. Pass a point instead.`,
      );
    }
    if (!entry.drawnWithArea) {
      throw new Error(
        `Inspector.pointer.${call}(): UI node "${id}" (${entry.type}) is drawn with no area, so no point on it can be hit. It may be scaled to 0 on an axis or not laid out yet.`,
      );
    }
    return {
      x: entry.bounds.x + entry.bounds.width / 2,
      y: entry.bounds.y + entry.bounds.height / 2,
    };
  }

  private describePointerHit(
    point: { x: number; y: number },
    found: RendererUIHit | null,
    index: readonly UIIndexEntry[],
  ): InspectorPointerHit {
    const path = (found?.path ?? [])
      .map((container) =>
        index.find((entry) => entry.displayObject === container),
      )
      .filter((entry) => entry !== undefined)
      .map((entry) => ({ id: entry.id, type: entry.type }));
    const first = found?.path[0];
    const owner =
      first === undefined ? undefined : getPointerBlockerOwner(first);
    let blocker: InspectorPointerHit["blocker"] = null;
    if (owner !== undefined) {
      const host = index.find((entry) => entry.displayObject === owner);
      blocker = { scope: host ? { id: host.id, type: host.type } : null };
    }
    return { path, point, consumed: found?.consumed ?? false, blocker };
  }

  private dispatchPointer(
    call: string,
    type: RendererPointerEventType,
    target: InspectorPointerTarget,
    button?: 0 | 1 | 2,
  ): InspectorPointerHit {
    if (button !== undefined) this.assertPointerButton(button, call);
    const resolved = this.resolvePointerTarget(target, call);
    resolved.adapter.dispatchPointerEvent(type, resolved.point, button);
    return resolved.hit;
  }

  private buildCameraSnapshot(): CameraSnapshot | null {
    const match = this.findTopmostCamera();
    if (!match) return null;
    const { scene, camera } = match;
    return {
      sceneId: this.getSceneId(scene),
      sceneName: scene.name,
      name: camera.cameraName ?? null,
      priority: camera.priority ?? 0,
      position: {
        x: camera.position.x,
        y: camera.position.y,
      },
      zoom: camera.zoom,
      rotation: camera.rotation,
    };
  }

  private findTopmostCamera():
    | { scene: Scene; camera: CameraComponentLike }
    | undefined {
    const stack = this.engine.scenes.all;
    for (let i = stack.length - 1; i >= 0; i--) {
      const scene = stack[i];
      if (!scene) continue;

      let highest: CameraComponentLike | undefined;
      for (const entity of scene.getEntities()) {
        // Matches DisplaySystem, which reaches cameras through a query and so
        // never sees a dormant one.
        if (!entity.isActive) continue;
        for (const component of entity.getAll()) {
          if (component.constructor.name !== "CameraComponent") continue;
          const camera = component as unknown as CameraComponentLike;
          if (
            camera.enabled &&
            (!highest || (camera.priority ?? 0) > (highest.priority ?? 0))
          ) {
            highest = camera;
          }
        }
      }

      if (highest) {
        return { scene, camera: highest };
      }
    }

    return undefined;
  }

  private buildInputSnapshot(): InputStateSnapshot {
    const input = this.engine.context.tryResolve(InputManagerRuntimeKey);
    return (
      input?.snapshotState() ?? {
        keys: [],
        actions: [],
        mouse: { x: 0, y: 0, buttons: [], down: false },
        pointers: [],
        gamepad: { buttons: [], axes: [] },
      }
    );
  }

  private getSceneEvents(scene: Scene): EventLogEntry[] {
    const sceneId = this.getSceneId(scene);
    return this.iterateLog()
      .filter((entry) => entry.sceneId === sceneId)
      .map(({ entry }) => ({ ...entry }));
  }

  private inferSceneIdFromPayload(data: unknown): string | undefined {
    if (!data || typeof data !== "object") return undefined;
    const record = data as Record<string, unknown>;

    const scene =
      this.extractScene(record["scene"]) ??
      this.extractSceneFromEntity(record["entity"]) ??
      this.extractSceneFromEntity(record["oldScene"]) ??
      this.extractSceneFromEntity(record["newScene"]);

    return scene ? this.getSceneId(scene) : undefined;
  }

  private extractScene(value: unknown): Scene | undefined {
    return value instanceof Scene ? value : undefined;
  }

  private extractSceneFromEntity(value: unknown): Scene | undefined {
    if (!value || typeof value !== "object") return undefined;
    const maybeEntity = value as { tryScene?: Scene | null };
    return maybeEntity.tryScene ?? this.extractScene(value);
  }

  /**
   * Entity lookup shared by the query helpers. A `number` is an `entity.id`;
   * a string is matched against `entity.name` first and then against
   * `String(entity.id)`, the spelling `snapshot()`, `snapshotScene()` and the
   * event log's `targetId` use. A name therefore wins over an id with the
   * same spelling.
   *
   * A name resolves to the first active entity of the active scene, the way
   * `Scene.findEntity` does, so a deactivated entity reads as absent under
   * its name. An id resolves any entity `getEntityCount()` counts: anywhere
   * on the scene stack, dormant and inactive included, destroyed excluded —
   * the set `getEntities()` and `snapshot()` hand ids out of.
   */
  private resolveEntity(nameOrId: string | number): Entity | undefined {
    if (typeof nameOrId === "string") {
      const named = this.engine.scenes.active?.findEntity(nameOrId);
      if (named) return named;
    }
    for (const scene of this.engine.scenes.all) {
      for (const entity of scene.getEntities()) {
        if (entity.isDestroyed) continue;
        const matches =
          typeof nameOrId === "number"
            ? entity.id === nameOrId
            : String(entity.id) === nameOrId;
        if (matches) return entity;
      }
    }
    return undefined;
  }

  private resolveComponent(
    nameOrId: string | number,
    componentClass: string,
  ): Component | undefined {
    const entity = this.resolveEntity(nameOrId);
    if (!entity) return undefined;
    for (const comp of entity.getAll()) {
      if (comp.constructor.name === componentClass) return comp;
    }
    return undefined;
  }

  private entityToQuerySnapshot(entity: Entity, scene: Scene): EntitySnapshot {
    const transform = this.getTransform(entity);
    const snapshot: EntitySnapshot = {
      id: entity.id,
      name: entity.name,
      sceneId: this.getSceneId(scene),
      tags: [...entity.tags].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      components: [...entity.getAll()]
        .map((component) => component.constructor.name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      active: entity.isActive,
    };
    if (transform) {
      snapshot.position = {
        x: transform.position.x,
        y: transform.position.y,
      };
    }
    return snapshot;
  }

  private getTransform(entity: Entity): Transform | undefined {
    return entity.has(Transform) ? entity.get(Transform) : undefined;
  }

  /**
   * Reflect a component's own enumerable fields plus its public prototype
   * getters. Getters make derived read-only state (`get isOnCooldown()`,
   * `get health()`) visible without extra diagnostic code. Keys named in the
   * class's `static inspectExclude` are left out.
   */
  private collectComponentState(comp: Component): Record<string, unknown> {
    // These live on Component.prototype as accessors, so neither loop below
    // reaches them. `enabled` alone is ambiguous once entities can be dormant:
    // `effectiveEnabled` is what says whether the component is running.
    // `updatePriority` appears only when it moves the component off add order.
    const result: Record<string, unknown> = {
      enabled: comp.enabled,
      effectiveEnabled: comp.effectiveEnabled,
    };
    if (comp.updatePriority !== 0) result.updatePriority = comp.updatePriority;
    const excluded = this.collectExcludedKeys(comp);
    for (const key of Object.getOwnPropertyNames(comp)) {
      if (key === "entity" || excluded.has(key)) continue;
      // Skip private-by-convention fields. Components hold pixi/rapier handles
      // (e.g. _body) on underscore-prefixed slots; exposing them in
      // snapshots would either crash JSON.stringify on cycles or leak
      // meaningless object identities.
      if (key.startsWith("_")) continue;
      let value: unknown;
      try {
        value = (comp as unknown as Record<string, unknown>)[key];
      } catch {
        // Own accessor property whose getter threw — skip it, same as a
        // prototype getter below, rather than blank the whole snapshot.
        continue;
      }
      if (!isSerializableValue(value)) continue;
      result[key] = value;
    }
    for (const key of this.collectGetterNames(comp)) {
      if (key in result || excluded.has(key)) continue;
      let value: unknown;
      try {
        value = (comp as unknown as Record<string, unknown>)[key];
      } catch {
        // Getter threw (e.g. reads a sibling that isn't attached yet) — skip
        // it rather than let one bad getter blank the whole snapshot.
        continue;
      }
      if (!isSerializableValue(value)) continue;
      result[key] = value;
    }
    return result;
  }

  /**
   * Public getter names declared anywhere from `comp`'s own prototype up to
   * (excluding) `Component.prototype` — so a subclass's `get isOnCooldown()`
   * is reflected, but the base class's own getters (`scene`, `context`) never
   * are, since those resolve entity/DI wiring rather than component state.
   */
  private collectGetterNames(comp: Component): string[] {
    const names = new Set<string>();
    let proto: object | null = Object.getPrototypeOf(comp) as object | null;
    while (proto && proto !== Component.prototype) {
      for (const [key, descriptor] of Object.entries(
        Object.getOwnPropertyDescriptors(proto),
      )) {
        if (key === "constructor" || key.startsWith("_")) continue;
        if (typeof descriptor.get === "function") names.add(key);
      }
      proto = Object.getPrototypeOf(proto) as object | null;
    }
    return [...names];
  }

  /**
   * Keys named in `static inspectExclude` on the component's class or any
   * base class, merged so a subclass adds to its base's list.
   */
  private collectExcludedKeys(comp: Component): Set<string> {
    const excluded = new Set<string>();
    let ctor: unknown = comp.constructor;
    while (typeof ctor === "function" && ctor !== Component) {
      if (Object.hasOwn(ctor, "inspectExclude")) {
        for (const key of (ctor as typeof Component).inspectExclude ?? []) {
          excluded.add(key);
        }
      }
      ctor = Object.getPrototypeOf(ctor);
    }
    return excluded;
  }

  /** Live entities across every scene on the stack, dormant ones included. */
  getEntityCount(): number {
    let count = 0;
    for (const scene of this.engine.scenes.all) {
      for (const entity of scene.getEntities()) {
        if (!entity.isDestroyed) count++;
      }
    }
    return count;
  }

  private getSceneId(scene: Scene): string {
    let id = this.sceneIds.get(scene);
    if (!id) {
      this.nextSceneId++;
      id = `scene-${this.nextSceneId}`;
      this.sceneIds.set(scene, id);
    }
    return id;
  }

  private assertNonNegativeInteger(value: number, name: string): void {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${name} requires a non-negative integer.`);
    }
  }

  /**
   * A point comes from the caller. A non-finite coordinate reaches the hit
   * test and the coordinates of the event that is dispatched.
   */
  private assertFinitePointerCoordinate(
    value: number,
    name: string,
    call: string,
  ): void {
    if (!Number.isFinite(value)) {
      throw new Error(
        `Inspector.pointer.${call}(): ${name} must be finite, got ${value}.`,
      );
    }
  }

  /**
   * A button comes from the caller. The DOM numbers only these three, so any
   * other value would reach the dispatched event with no `buttons` bit of its
   * own and press nothing.
   */
  private assertPointerButton(button: number, call: string): void {
    if (button !== 0 && button !== 1 && button !== 2) {
      throw new Error(
        `Inspector.pointer.${call}(): button must be 0, 1 or 2, got ${button}.`,
      );
    }
  }

  private assertPositiveDelta(ms: number, name: string): void {
    if (!Number.isFinite(ms) || ms <= 0) {
      throw new Error(`${name} requires a positive number.`);
    }
  }

  private assertNonEmptyString(value: string, name: string): void {
    if (value.trim().length === 0) {
      throw new Error(`${name} requires a non-empty string.`);
    }
  }
}

function isSerializableValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  const t = typeof value;
  if (t === "function") return false;
  if (t !== "object") return true;
  if (Array.isArray(value)) return true;
  // The engine's own value type reads as `{ x, y }`, so it counts as data.
  if (value instanceof Vec2) return true;
  if (value instanceof StateMachine) return true;
  // Plain objects pass; class instances (Pixi, Rapier, Yoga, etc.) don't.
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Yield to a real macrotask (not just a microtask/`Promise.resolve()`), so
 * any microtask chain queued during the synchronous `stepFrames()` call above
 * it — a scene transition's `await`, a dialogue runner's promise chain — gets
 * to fully drain before the next frame steps. Posting through a
 * `MessageChannel` schedules a genuine macrotask in both browsers and Node,
 * without `setTimeout`'s minimum-delay clamping.
 */
function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });
}

function safeClone(
  value: unknown,
  replacer?: (key: string, value: unknown) => unknown,
): unknown | undefined {
  try {
    return JSON.parse(JSON.stringify(value, replacer)) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Invoke a contributor's `inspectComponent` hook, tolerating one that throws
 * (mid-teardown, no parent yet, etc.).
 * Normalises a `null`/`undefined` result to `undefined` so the caller can omit
 * the namespace entirely.
 */
function tryInspectComponentFacet(
  contributor: InspectorFacetContributor,
  component: Component,
): unknown {
  try {
    const facet = contributor.inspectComponent(component);
    return facet === undefined || facet === null ? undefined : facet;
  } catch {
    return undefined;
  }
}

function serializeEventPayload(payload: unknown): unknown | null {
  if (payload === undefined) return null;
  const cloned = safeClone(payload, summarizeInstance);
  return cloned === undefined ? { _unserializable: true } : cloned;
}

/**
 * `JSON.stringify` replacer that keeps a logged payload, or a reflected
 * component field, to the data it is about. Engine events pass live objects —
 * `component:added` is typed to carry the `Component` itself — and a deep copy
 * of one also copies its entity backref, that entity's scene, and every engine
 * internal reachable from there. Plain objects, arrays and primitives are
 * cloned; any other class instance is stored as a compact ref, which is also
 * what keeps such a payload free of cycles.
 *
 * Event subscribers receive the live object either way; the ref applies only
 * to the log's stored copy. A class that defines `toJSON` keeps that result,
 * since `JSON.stringify` applies it before the replacer runs.
 */
function summarizeInstance(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (isSerializableValue(value)) return value;
  if (value instanceof Component) return { component: value.constructor.name };
  if (value instanceof Entity) return { id: value.id, name: value.name };
  if (value instanceof Scene) return { name: value.name };
  return { _type: value.constructor?.name ?? "Object" };
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortJsonValue(value));
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortJsonValue(item));
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0),
    );
    const result: Record<string, unknown> = {};
    for (const [key, child] of entries) {
      result[key] = sortJsonValue(child);
    }
    return result;
  }

  return value;
}

function decodeBase64(base64: string): Uint8Array {
  if (typeof atob === "function") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  const bufferCtor = (
    globalThis as {
      Buffer?: {
        from(value: string, encoding: "base64"): Uint8Array;
      };
    }
  ).Buffer;
  if (bufferCtor) {
    return bufferCtor.from(base64, "base64");
  }

  throw new Error(
    "Inspector.capture.png() is not supported in this environment.",
  );
}

function assertRenderMode(render: InspectorRenderMode | undefined): void {
  if (
    render !== undefined &&
    render !== "all" &&
    render !== "last" &&
    render !== "none"
  ) {
    throw new Error(
      `Inspector: render must be all, last, or none, got ${String(render)}.`,
    );
  }
}
