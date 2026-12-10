# @yagejs/debug

Depends on `@yagejs/core`, `@yagejs/renderer`. Debug overlay and performance tools.

## Setup

```ts yage-context="engine"
import { DebugPlugin } from "@yagejs/debug";

engine.use(
  new DebugPlugin({
    startEnabled: true, // show on launch (default false)
    toggleKey: "Backquote", // key to toggle (default backtick)
    stepKey: "Period", // advance one frozen frame
    maxGraphics: 256, // graphics pool size
    maxHudLines: 32,
    flags: { "walls.show-walls": true }, // format: "contributorName.flagName"
    deterministicSeed: 0x00c0ffee, // optional: pin every scene RNG to this seed
    startFrozen: false, // true boots with inspector.time frozen (default false)
    eventLog: true, // record bus, entity and scene events (default true)
  }),
);
```

`DebugPlugin` installs the Inspector (`InspectorKey`) when the game has not installed one, and removes the one it installed on destroy. An Inspector the game installed through `InspectorPlugin` is reused and left in place. The overlay's clock, step key and event log all run through it.

`deterministicSeed` is opt-in. It becomes the default seed of `engine.sceneRandom`, so every scene RNG starts from it as the scene enters and a test run rolls the same numbers without calling `inspector.setSeed(...)`. A `setSeed` call overrides it for current and later scenes until `engine.sceneRandom.clearSeed()`. `globalRandom` is not affected. Leave it unset for normal debug builds so randomness behaves as in production.

### The debug global

An engine built with `debug: true` publishes `window.__yage__` as `start()` begins, carrying `logger`, `ready` and, once `DebugPlugin` has installed it, `inspector`. `DebugPlugin` also supplies the controls accessed through `inspector.time`.

```ts yage-context="browser"
await window.__yage__.ready; // start() finished: plugins installed, loop running, onStart done
```

`inspector` appears when `DebugPlugin` installs it, partway through `start()` and after the global is published. Read it after `ready`; a predicate that can run earlier reads `window.__yage__?.inspector?.…`, because `window.__yage__.inspector.x` throws while it is still undefined.

`ready` is what an out-of-page driver waits on after a page load or reload. The global appears before startup work, so its presence alone does not mean the engine got anywhere; a boot failure rejects `ready` with the error that stopped it, instead of leaving a poller to time out.

The host pushes the first scene after `await engine.start()`, so `ready` does not cover it. Wait for a scene separately. The clock is running at this point unless `DebugPlugin` was given `startFrozen`, so poll rather than step — `stepUntil` and `step` throw on a clock that is not frozen:

```ts yage-context="browser,playwright"
await page.evaluate(() => window.__yage__.ready);
await page.waitForFunction(
  () => window.__yage__.inspector.getSceneStack().length > 0,
);
```

Inspector frame stepping is synchronous by default:

```ts yage-context="browser"
window.__yage__.inspector.time.freeze();
window.__yage__.inspector.time.step(); // advance 1 frame at the configured dt
window.__yage__.inspector.time.step(30); // advance 30 frames at the configured dt
window.__yage__.inspector.time.setDelta(30); // change configured dt to 30ms
window.__yage__.inspector.time.thaw();
```

`inspector.time.step(N)` advances `N` frames at the configured dt — each frame is its own full pass through the SystemScheduler, so tweens, AI, and `Component.update(dt)` see one normal-sized frame at a time. To change the per-frame dt, call `inspector.time.setDelta(ms)` first.

`time.getFrame()` reads the real game-loop frame count during automatic and manual playback. `snapshot().frame`, event-log frames and logger frames use that same identity. Capture a baseline before stepping and compare relative advancement; freezing and clearing the event log do not reset the count.

### Async stepping (`stepUntil` / `stepAsync`)

`time.step(N)` is fully synchronous. A `SceneManager` transition, or any other logic that resolves through a promise chain, queues its continuation as a microtask. A plain, synchronous `step()` call never drains that queue, so a script waiting on the transition sees stale state and looks stuck. `stepUntil`/`stepAsync` yield to a real macrotask after every frame instead, which lets pending microtasks run before the next frame steps:

```ts yage-context="inspector"
// Advance until a condition holds, or throw after too many frames:
const frames = await inspector.time.stepUntil(
  () => inspector.getSceneStack().some((s) => s.name === "level2"),
  { maxFrames: 300 }, // default 600 (10s at 60fps); throws if never satisfied
);

// Advance a known number of frames, still draining async work between them:
await inspector.time.stepAsync(45);
await inspector.time.stepAsync(10, { dtMs: 32 }); // custom per-frame dt
```

`stepUntil` checks the predicate before stepping, resolving `0` immediately if it is already true, then again after each frame. It resolves with the number of frames it took. The clock must be frozen first, same as `time.step` — `inspector.drive()` below does that for you. Prefer `stepUntil`/`stepAsync` over `time.step(N)` whenever the sequence crosses a scene transition, an async dialogue or cutscene runner, or anything else that resolves off the synchronous call stack.

### Exclusive clock control

Acquire a lease when a tool needs to control the clock across several calls:

```ts yage-context="inspector"
const time = inspector.time.acquire(); // InspectorTimeLease
try {
  time.freeze();
  await time.stepAsync(30, { dtMs: 1000 / 60 });
} finally {
  time.release();
}
```

`InspectorTimeControl` defines the queries and mutators above.
`InspectorTimeLease` adds `release()`, and `InspectorTime` adds `acquire()` and
`isOwned()`. All three types are exported by `@yagejs/core`. Acquisition needs
`DebugPlugin` and throws if another caller owns the clock. While leased, raw
`inspector.time` mutators reject; queries remain available. Acquisition and
release do not freeze, thaw, change delta or advance frames. Release is
idempotent. A released lease can query but cannot mutate.

Raw `stepAsync` and `stepUntil` hold an operation lease until they settle.
Await each operation before starting another, including calls through one
lease. `inspector.drive()` holds its own lease and restores the previous
frozen state before releasing it. Use the drive context's controls inside a
drive.

## Inspector test surface

`window.__yage__.inspector` exposes deterministic test controls in addition to the snapshot/query API:

```ts yage-context="inspector"
inspector.setSeed(42); // reseed every scene RNG (calls engine.sceneRandom.setSeed)
inspector.input.hold("ArrowRight", 30); // press, step N frames, release (sync)
inspector.input.tap("Space", 1); // sync; steps through time.step()
inspector.input.fireAction("jump", 1); // sync; one-frame pulse per frame
inspector.events.getLog(); // EventLogEntry[]; source: "bus" | "entity" (targetId = emitter id) | "scene"
inspector.events.setCapacity(1_000); // ring buffer size (default 500)
inspector.events.setEnabled(false); // stop recording (zero per-event allocation)
inspector.events.isEnabled(); // current on/off state
inspector.events.clearLog(); // discard retained entries before observing another action
inspector.snapshotJSON(); // stable, sorted JSON for diffing
inspector.snapshotScene("level2"); // one scene's snapshot, by name or by id
inspector.getEntity(42); // one entity, by name or by entity id
inspector.getComponentData(42, "Health"); // same addressing for the component reads
inspector.getEntityCount(); // live entities across the scene stack, no snapshot built
inspector.getEntities({ allScenes: true }); // every scene, bottom to top; e.sceneId = getSceneStack()[].id
inspector.time.isAdvancing(); // true if a real frame ticked within the last 250ms
```

Every `inspector.input` verb writes engine input state and reaches no
`@yagejs/ui` element, so none of them clicks a button. `inspector.pointer`
does — see "Clicking the user interface".

A game or plugin registers an API of its own under a namespace with
`inspector.addExtension(namespace, api)`, on the `Inspector` resolved from
`InspectorKey` in `@yagejs/core`. A test reads that API back through the
matching getter, `inspector.getExtension<T>(namespace)`, reached as
`window.__yage__.inspector`. See
[Inspector extension namespaces](#inspector-extension-namespaces) for both
calls and for the `debug` namespace `DebugPlugin` installs.

`events.waitFor(pattern, { withinFrames?, source? })` resolves with the earliest
retained match without consuming it. Repeated waits can return the same entry.
Clear the log before the action when the assertion needs a new occurrence:

```ts yage-context="inspector"
await inspector.drive(async ({ events, input }) => {
  events.clearLog();
  await Promise.all([
    events.waitFor("player:jumped", { withinFrames: 30 }),
    input.hold("Space", 30),
  ]);
});
```

`withinFrames` must be a non-negative integer, including when history matches.
`0` checks retained history only and rejects immediately if unmatched. A
positive deadline counts real frames from registration during automatic or
manual playback. An event emitted during the deadline frame can satisfy the
wait; otherwise it rejects at that frame's completion. With a frozen clock,
the caller must advance frames. There is no wall-clock timeout. Disposing the
Inspector or disabling the log rejects pending waits. Re-enabling permits
new waits. RegExp matching preserves the caller's `lastIndex`, including
patterns with `g` or `y` flags.

A logged `payload` is plain data. Class instances in a payload are stored as a compact ref instead of a deep copy — `Entity` as `{ id, name }`, `Component` as `{ component: "Health" }`, `Scene` as `{ name }`, `Vec2` as `{ x, y }`, anything else as `{ _type: "ClassName" }`.

A `component:added` payload:

```json
{
  "entity": { "id": 4, "name": "player" },
  "component": { "component": "Health" }
}
```

Engine events carry live objects — `component:added` passes the `Component` itself — so the ref is what keeps a log entry from copying the whole object graph reachable from it. Read a component's fields from the entity snapshot, not from the log. Subscribers (`engine.events.on`, `entity.on`) receive the live object either way; only the log's copy is a ref.

`snapshotScene(nameOrId)` tries the public `scene.name` first, then falls back to the inspector-assigned id from `snapshot().scenes[].id` / `getSceneStack()[].id`. If more than one active scene shares the name it throws rather than guessing — pass the id instead.

Scene ids identify scene instances for the Inspector's lifetime. New instances
receive new ids even when they have the same name, so ids are not stable keys
for comparing rebuilt runs. All entity counts exclude destroyed entities and
include dormant and inactive ones.

The per-entity query helpers (`getEntity`, `getEntityPosition`,
`hasComponent`, `getComponentData`) take a name or an entity id. A name
resolves the first active entity of the active scene. An id resolves one
entity anywhere on the scene stack, dormant and inactive included, destroyed
excluded — the population `getEntityCount()` counts. The id may be a number
(`getEntities()[].id`) or a string (`snapshot().scenes[].entities[].id`, an
event log `targetId`). A string is matched as a name first, so a name wins
over an id with the same spelling.

`WorldEntitySnapshot` includes `name`, optional `key`, `generation` and
`pooled` alongside `id` and `active`. `parent` is the parent entity's id or
`null`; `childName` is the name held under that parent (`parent.getChild(name)`)
and is absent for an unnamed child.

Snapshot clock readings come from their runtime owners: `fixedStepIndex` from
the scheduler, `interpolationAlpha` from the game loop, each scene's `elapsed`
and `fixedElapsed` from `SceneTime`, and `scene.physics.elapsed` from its
physics world (`0` without physics). Elapsed readings are seconds; compare
timestamps from the same clock.

`getInputState()` returns the input snapshot on its own — `{ keys, actions, mouse, pointers, gamepad }`, the same object `snapshot().input` carries. Use it to read what is held without paying for a full `snapshot()`, which walks every scene and entity. With no `InputPlugin` active it returns the empty shape rather than throwing.

`time.isAdvancing(withinMs = 250)` reports whether the game loop actually ticked within the last `withinMs` milliseconds, independent of `time.isFrozen()`. A frozen clock that isn't being stepped reads `isAdvancing() === false`, but a manual `time.step`/`stepUntil`/`stepAsync` fires a real tick, so `isAdvancing()` reads `true` for `withinMs` after one. A game that has stalled without being frozen — a hung `await`, a runaway synchronous loop — also reads `false`. `isFrozen()` alone can't tell those two cases apart; `isAdvancing()` exists for that.

### Clicking the user interface (`inspector.pointer`)

`inspector.input`'s pointer verbs write `InputManager` state. They drive
gameplay input — action maps, `isPressed`, pointer position — and never reach
a `@yagejs/ui` primitive, which receives clicks as renderer events on its own
container. A scenario calling `input.pointerDown` over a button gets no
`onClick`.

`inspector.pointer` dispatches real DOM pointer events at the renderer's
canvas, so the renderer hit-tests and delivers them exactly as it does for a
person clicking. Stacking order, a disabled button's pointer mode, clipping
and the auto-consume marking all apply.

```ts yage-context="inspector" yage-group="pointer"
const surface = inspector.snapshot().scenes[0]?.ui?.root;
const button = surface?.children[0];
if (!button) throw new Error("The first scene has no UI element.");
const hit = inspector.pointer.click(button.id); // or click({ x, y })
hit.path.some((node) => node.type === "UIButton"); // true
```

- `click`, `down`, `up` and `move` dispatch; `hitTest` resolves and reports
  without dispatching. `down` and `up` take `{ button }`, left by default;
  `move` takes none and carries whichever button a `down` left held.
- The target is a `UINodeSnapshot.id`, resolved to the centre of that node's
  `bounds`, or a virtual-space point. `bounds` is the snapshot's on-screen box:
  the axis-aligned box around the element's four corners, so a scaled or
  rotated element reports the area it covers. `layout` beside it is Yoga's
  parent-relative box and locates nothing on the canvas. An id whose `bounds`
  have no area, such as an element scaled to 0, throws, naming the node.
- The returned hit carries `path` — every node the chain crosses, innermost
  first, empty when the point reached none — plus the `point` used,
  `consumed`, and `blocker`: `{ owner }` when the point landed on a surface
  that blocks the pointer for another element, such as a modal focus
  scope's blocker (`owner` is that element's node, or `null` when it is not
  one, as for a React `UIRoot`'s scope), `null` otherwise. A button's label is a node of its own and sits on top of the
  button, so search `path` for the element you mean rather than reading its
  first entry.
- One primary mouse pointer. A touch pointer or a second finger stays with
  `inspector.input`, which takes a pointer id and type and reaches no button.
- Requires `RendererPlugin`. The four verbs that dispatch also need one rendered
  frame; `hitTest` does not. The renderer hit-tests against the last object
  drawn and drops every event until one exists. Each guard throws and names what
  to do.

Timing runs two ways, and both matter to an assertion. The button's `onClick`
has already run when the call returns, because delivery is synchronous. Engine
input state reflects the press at the next frame's drain, so step one frame
before asserting on an action.

```ts yage-context="inspector" yage-group="pointer"
inspector.pointer.click(button.id); // onClick has run
inspector.time.step(1); // the action map has now seen the press
```

### Screenshots (`inspector.capture`)

`capture` renders the current stage to a PNG, so a frozen clock gives the exact
frame that was stepped to. It requires `RendererPlugin` and throws without it.

```ts yage-context="inspector"
await inspector.capture.dataURL(); // "data:image/png;base64,..."
await inspector.capture.pngBase64(); // the base64 payload alone
await inspector.capture.png(); // Uint8Array of PNG bytes
```

`dataURL()` is the one to return from a `page.evaluate` — bytes do not survive
the trip out of the page. `png()` decodes the same image for a caller that
writes a file. Inside a drive, `ctx.capture(label?)` takes the same image and
files it in the result's `captures` as `{ label, dataUrl }`.

The HUD's FPS and timing readouts differ between runs. Hide them with
`getExtension<DebugDiagnostics>("debug")?.setHudVisible(false)` before a capture
that gets compared.

### `inspector.drive(fn, opts?)` — one probe, frozen and cleaned up

`drive` runs a callback against the running game with the clock held still, hands it awaitable play verbs, and reports what happened as one object. It freezes the clock for the duration and returns it to the state it found it in, and releases every synthetic input afterwards, so no key stays held.

```ts yage-context="browser"
const run = await window.__yage__.inspector.drive(async (ctx) => {
  const i = window.__yage__.inspector;
  ctx.input.keyDown("KeyD");
  const frames = await ctx.until(
    () => (i.getEntityPosition("player")?.x ?? 0) > 950,
    { maxFrames: 240 },
  );
  ctx.input.clearAll();
  await ctx.step(10);
  return { frames, spent: ctx.framesUsed, x: i.getEntityPosition("player")?.x };
});
// { ok: true, value: { frames, spent, x }, framesUsed, durationMs, captures, state }
```

The context carries `step(frames?, { dtMs? })`, `until(predicate, { maxFrames?, dtMs? })`, `input`, `events`, `capture(label?)` and a live `framesUsed`, the real game-loop frames spent by the drive. Use `ctx.step`/`ctx.until` and `ctx.input` to advance frames: raw `inspector.time` controls reject while the drive owns the clock. Read `ctx.framesUsed` without destructuring it; it is a getter, and a destructured copy keeps the value read at that moment. Every frame-advancing call is awaitable and drains async work between frames, including `input.tap`, `input.hold` and `input.fireAction`.

Nothing the callback throws escapes: a throw, including a failed assertion, comes back as `{ ok: false, error, timedOut }`, and the clock is restored either way. A missing `DebugPlugin` throws from the `drive()` call itself.

Every result carries a `state` readout — `{ keys, actions, scenes }` — captured at the moment the run ended, before its cleanup releases synthetic input. Read it to see what the callback left held, rather than re-deriving it from a snapshot taken afterward.

Pass `opts.maxFrames` to bound the run: the budget is checked before each frame-advancing call, and once it is spent the drive ends with `ok: false`, `error`, and `timedOut: true`. A single call asking for more frames than the budget still runs them all, so `framesUsed` can end above `maxFrames` — the budget stops a loop, it does not truncate one call. Omit it and a default of 10,000 frames applies; pass `Infinity` to disable the cap entirely. Derive a tighter budget from the game's own numbers rather than guessing: a 900px gap at 300px/s is 3 seconds, so 180 frames at 1/60 — drive it with `until(pred, { maxFrames: 240 })` and let the predicate decide when to move on, or pass `{ maxFrames: 240 }` to `drive()` itself as a backstop for the whole run.

### `input.whileHolding(codes, fn)` — a scoped hold for a maneuver

`whileHolding` holds `codes` for the duration of `fn`, then restores what was held before — including when `fn` throws. A code already down on entry is left alone at both ends, so nested calls compose by lexical scope even when their code sets overlap, and a key a plain `input.keyDown` is holding survives too. It never calls `input.clearAll()`, which would drop the caller's keys along with its own. It resolves with whatever `fn` returned, so a hold can wrap a verb that reports something — `whileHolding(codes, () => until(pred))` gives back the frames it took.

```ts
import type { InspectorDriveContext } from "@yagejs/core";

declare const ctx: InspectorDriveContext; // the drive callback's argument
declare function atExit(): boolean; // game-specific checks
declare function gapAhead(): boolean;

await ctx.input.whileHolding(["KeyD"], async () => {
  while (ctx.framesUsed < 900 && !atExit()) {
    if (gapAhead()) {
      await ctx.input.whileHolding(["Space"], () => ctx.step(6));
      continue;
    }
    await ctx.step(1);
  }
});
// "KeyD" releases here; the nested jump released "Space" on its own way out
// without touching "KeyD".
```

This is the building block for a policy loop that reads state and picks an input every frame — an `if`/`else` chain with `continue` for priority, an ordinary async function for a maneuver with phases, and `whileHolding` for "keep holding this while a nested maneuver runs." `input.keyDown`/`keyUp` still work for a hold with no natural scope.

Which mechanism suits a given question — a drive on the game page, a lab
scenario, or the Inspector verbs on their own — plus frame budgets and the
traps of driving a live page, is in `llms/play-sessions.md`.

`@yagejs-tools/lab` builds the same verbs for a scenario's `drive`, adding `scene`, `controls` and `expect`, so a probe worth keeping moves into a scenario file with little edited. Four things do change on the way:

- A scenario's `drive` returns `void`. Assert inside the callback with `expect` instead of returning a measurement.
- `fireAction` differs: this one pulses the action once per frame, while the lab holds it down for the whole span. A hold-to-charge move behaves differently under each.
- `pressAction`/`releaseAction` exist only on the lab's context — core's input contract has no sustained-action calls.
- A scenario's own `drive`, run through `yage-lab test` or the lab panel's Run button, gets no frame budget — the test runner (or the panel) owns that timeout instead. The budget applies only to an ad-hoc `LabApi.drive()` call.

### Component state reflection

`snapshot()` and `getComponentData()` reflect a component's own enumerable
fields plus its public getters (`get isReady()`, `get health()`, and similar).
Fields and getters starting with `_` are excluded. Functions and non-plain-object
values are excluded too, because Pixi/Rapier handles and other class instances
would leak meaningless object identities; `Vec2` is the exception and reads as
`{ x, y }`. A field declared with `this.sibling()` or `this.service()` is
skipped as well. Engine objects nested inside a field become compact refs, the
same ones the event log stores: an entity reads as `{ id, name }`, a component
as `{ component }`, a scene as `{ name }`, and any other class instance as
`{ _type }`. A getter that throws is skipped rather than failing the whole
diagnostic snapshot. Inspector snapshots are not save data.

Reflection reads fields and getters only. No path calls a `serialize()` method
on a component, so defining one adds nothing to what the Inspector shows. To
publish a value the rules above exclude — a derived number, or a summary of an
excluded field — declare a public getter for it.

A component keeps bulk data out of its reflected state with a static list;
lists merge down the class chain:

```ts
import { Component } from "@yagejs/core";

class NavGrid extends Component {
  static inspectExclude = ["cells"]; // one entry per grid cell
  cells: number[] = [];
}
```

### Render facet — rendered geometry / visibility

`snapshot()` / `snapshotScene()` report each graphical component's _rendered_
state alongside its reflected fields, under `facets.render`
(`RenderFacetSnapshot` from `@yagejs/renderer`). This is computed on demand from
the live display object, so it reflects what is actually painted. The facet only appears when
`RendererPlugin` is active (it registers the contributor that produces the facet).

```ts yage-context="inspector" yage-group="facet"
const scene = inspector.snapshot().scenes[0];
const e = scene?.entities.find((ent) => ent.id === "3");

// Entity-level facet (first painted component the entity added):
e?.facets?.render; // { bounds: { x, y, width, height } | null, visible }

// Per-component facet (read this for entities with several graphical components):
e?.components.find((c) => c.type === "SpriteComponent")?.facets?.render;
```

`bounds` are **world-space** pixels — the same coordinate space as
`entity.transform`, before the camera and responsive `fit` transform are
applied. They are measured from the geometry itself, so a sized-but-hidden
object still reports its real box. `bounds` is `null` only when there is no
geometry to measure (an empty `Graphics`, a zero-area object) — never merely
because the object is hidden. Read `visible` for the hidden/shown state.

`SplitTextComponent` adds per-glyph reporting, so a typewriter reveal is
observable without touching Pixi internals. The component state reports the
declared string, while the facet reports what is on screen:

```ts yage-context="inspector" yage-group="facet"
import type { SplitTextRenderFacet } from "@yagejs/renderer";

// `facets.render` is typed as the base facet; widen it to read the extras:
const split = e?.components.find((c) => c.type === "SplitTextComponent")?.facets
  ?.render as SplitTextRenderFacet | undefined;
split?.glyphs; // [{ visible }, ...] in reading order
split?.visibleText; // painted glyphs joined, e.g. "Hel"
```

`glyphs` / `visibleText` cover only rendered glyph segments — `SplitText.chars`
excludes whitespace, so a fully-revealed `"Hello world"` reports `"Helloworld"`.
Compare _which glyphs_ are visible, not the verbatim string. `visible` is the
component's own (local) flag; Pixi v8 has no world-resolved getter, so a hidden
ancestor's state is not reflected.

**How it connects (no core↔renderer coupling).** `@yagejs/core`'s Inspector is
renderer-agnostic: it exposes a generic extension point — `registerFacetContributor()`
attaches namespaced `facets` to component/entity snapshots — with no
rendering-specific code. `RendererPlugin` registers a `RenderFacetContributor`
that owns the `render` namespace: it duck-types `inspectRender()` off each graphical
component and picks the first painted one for the entity-level facet. `bounds` /
`visible` are the shared fields; a component reports richer, mode-specific state
by widening `RenderFacetSnapshot<Extra>` (as `SplitTextComponent` does with
`glyphs` / `visibleText`). The built-in graphical components (`SpriteComponent`,
`AnimatedSpriteComponent`, `GraphicsComponent`, `TextComponent`,
`SplitTextComponent`) all implement `inspectRender()`.

### Collider facet — authored local geometry

`PhysicsPlugin` publishes `components[].facets.collider` and supports a direct
read through the existing Inspector contributor registry:

```ts yage-context="inspector,entity"
import { ColliderComponent } from "@yagejs/physics";

const facet = inspector.getComponentFacet(
  entity.get(ColliderComponent),
  "collider",
);
// ColliderFacetSnapshot | undefined
// { sensor: boolean, outlines: readonly ColliderOutlineSnapshot[] }
// Each outline: { vertices: readonly Vec2Like[], closed: boolean }
```

Both snapshot types are exported from `@yagejs/physics`. Vertices are local
pixels including the part's offset and rotation; apply `Transform.localToWorld`
once for world coordinates. Each compound part has one outline. Polygons use
the convex hull, polylines stay open, and curves use sampled line segments.
Reads return fresh authored geometry, including while inactive or detached,
and reflect current config. They do not report live collision contacts.

`Inspector.getComponentFacet<K extends keyof InspectorFacets & string>(component:
Component, namespace: K): InspectorFacets[K] | undefined` invokes only that
namespace's contributor. It does not reflect fields or build a scene snapshot.
Missing contributor, null/undefined result or a thrown inspection returns
`undefined`, matching snapshot omission. PhysicsPlugin registers its
contributor in `onStart` and removes it on teardown. An installed Inspector is
required (`InspectorPlugin` is enough); DebugPlugin is not.

### Inspector extension namespaces

Renderer-aware diagnostics live under the inspector extension namespace `debug`
(only present while `DebugPlugin` is installed). Pass `DebugDiagnostics` as the
type parameter so the returned methods are typed:

```ts yage-context="browser"
import type { DebugDiagnostics } from "@yagejs/debug";

const debug = window.__yage__.inspector.getExtension<DebugDiagnostics>("debug");
debug?.getCameraStack(); // every CameraComponent across the scene stack
debug?.getLayerTransform("game", "world");
debug?.getSceneRender("game"); // { alpha, visible, x, y } of the scene's whole render tree
debug?.isHudVisible();
debug?.setHudVisible(false); // hide HUD text readouts (FPS, timings); world-space
// debug graphics stay visible. Re-renders synchronously,
// so it works under a frozen clock — use before canvas
// captures to keep wall-clock text out of screenshots.
```

Plugins can publish their own inspector helpers the same way. Do it in
`onStart`: the Inspector is installed by a plugin, and every `install` has run
by then. Use `tryResolve` so the plugin still works in a build without one:

```ts yage-context="browser"
import { InspectorKey } from "@yagejs/core";
import type { EngineContext, Plugin } from "@yagejs/core";

interface Inventory {
  snapshot(): string[];
  grant(id: string): void;
}

class InventoryPlugin implements Plugin {
  readonly name = "inventory";
  readonly version = "1.0.0";
  private context!: EngineContext;

  constructor(private readonly inventory: Inventory) {}

  install(context: EngineContext): void {
    this.context = context;
  }

  onStart(): void {
    // In onStart: DebugPlugin or InspectorPlugin installs the Inspector, and
    // every install has run by now. tryResolve: a build without either has none.
    this.context.tryResolve(InspectorKey)?.addExtension("inventory", {
      listItems: () => this.inventory.snapshot(),
      grantItem: (id: string) => this.inventory.grant(id),
    });
  }
}

// From a test or the browser console:
const inventory = window.__yage__.inspector.getExtension<{
  listItems(): string[];
  grantItem(id: string): void;
}>("inventory");
```

## Agent-driven debugging: throwaway Inspector specs

The Inspector + frozen clock + scripted input together make a fast feedback loop
for LLM-assisted debugging and gameplay validation. The intended workflow is a
**throwaway Playwright spec**: write it, run it, delete it. Not a CI fixture.

Minimal template:

```ts yage-context="browser"
import { test, expect } from "@playwright/test";

test("can the player jump onto the ledge?", async ({ page }) => {
  await page.goto("/platformer.html");
  await page.waitForFunction(() => window.__yage__ !== undefined);
  await page.evaluate(() => window.__yage__.ready);
  await page.waitForFunction(
    () => window.__yage__.inspector.getSceneStack().length > 0,
  );

  const result = await page.evaluate(async () => {
    const i = window.__yage__.inspector;
    i.setSeed(42);
    const run = await i.drive(async ({ input, step }) => {
      await input.hold("ArrowRight", 30);
      await input.fireAction("jump", 1);
      await step(45);
      return i.snapshotJSON();
    });
    if (!run.ok) throw new Error(run.error);
    return run.value;
  });

  // Optionally also: await page.screenshot({ path: "/tmp/probe.png" });
  expect(result).toContain('"name":"player"');
});
```

Use it when:

- Validating a gameplay change you just made.
- Troubleshooting a reported bug ("does the door open after 30 frames of holding the lever?").
- Spot-checking emergent behavior in a scratch session.

Do **not** commit these to a CI suite. Magic frame counts tied to balance
constants make these specs brittle — when the player accelerates 5% faster, every
spec with `step(45)` breaks. Keep the spec for the duration of one debugging
session, then delete it.

Advance frame-by-frame through the drive context's `step`/`until`, or through
`inspector.time.stepAsync(N)` outside a drive. Use `dtMs` for the simulated
duration of each frame. A single large delta gives `Component.update`, tweens
and AI only one update, so it does not simulate a sequence of normal frames.

Known limitations:

- **Visuals**: `snapshotJSON()` covers structural state (positions, components, scene stack), not pixel output. `page.screenshot()` helps, but an agent's interpretation of the pixels is imperfect — combine both for confidence.
- **Audio**: no introspection surface, and WebAudio doesn't pause in step mode.
- **Wall-clock leaks**: `setTimeout`, `Date.now()`, and raw `performance.now()` reads bypass the frame clock. None in core YAGE today, but custom plugins might.
- **Frame count and delta are different.** `stepAsync(60)` runs 60 frames; `stepAsync(1, { dtMs: 1000 })` runs one large frame.

## Built-In Debug Views

- Physics collider outlines (green=dynamic, gray=static, blue=kinematic, yellow=sensor)
- FPS counter
- Entity count
- System timing breakdown
- Vector arrows registered with `drawVector`

## Vector Arrows

An arrow on an entity for a vector read fresh every frame — velocity, aim
direction, knockback, steering output. No retained vector state: you register a
callback, the overlay calls it each frame.

```ts
import { Component } from "@yagejs/core";
import { DebugRegistryKey } from "@yagejs/debug/api";
import { SteeringAgent } from "@yagejs-addons/steering";

class AgentVisual extends Component {
  private readonly agent = this.sibling(SteeringAgent);
  private stopArrow: (() => void) | undefined;

  onAdd(): void {
    // tryResolve, not use(): use() throws when DebugPlugin isn't installed.
    this.stopArrow = this.context.tryResolve(DebugRegistryKey)?.drawVector(
      this.entity,
      () => this.agent.velocity, // return null to skip a frame
      { scale: 0.35, color: 0x4ade80, minLength: 1 },
    );
  }

  onDestroy(): void {
    this.stopArrow?.();
  }
}
```

```ts
import type { Entity, Vec2Like } from "@yagejs/core";
import type {
  DebugRegistry as BaseDebugRegistry,
  DebugVectorOptions,
} from "@yagejs/debug/api";

interface DebugRegistry extends BaseDebugRegistry {
  drawVector(
    entity: Entity,
    vector: () => Vec2Like | null | undefined,
    options?: DebugVectorOptions,
  ): () => void; // disposer, idempotent
}
```

| Option      | Default          | Description                                                               |
| ----------- | ---------------- | ------------------------------------------------------------------------- |
| `scale`     | `1`              | Pixels of arrow per unit of the vector                                    |
| `color`     | `0xffffff`       | Arrow color                                                               |
| `alpha`     | `0.9`            | Arrow opacity                                                             |
| `origin`    | `{ x: 0, y: 0 }` | World-space offset from the entity's position (not rotated by the entity) |
| `minLength` | `0`              | Draw nothing below this length                                            |
| `width`     | `2`              | Shaft thickness, in screen pixels                                         |
| `headSize`  | `8`              | Arrowhead length, in screen pixels                                        |

- `minLength` is measured before `scale`, in the vector's own units. A
  zero-length vector never draws — it has no direction.
- Arrow length is world-space (scales with camera zoom); `width` and `headSize`
  are divided by the zoom, so they keep a constant on-screen size. `headSize` is
  clamped to the arrow's length — a very short arrow is all head, no shaft.
- The arrow starts at the entity's **world** position, so a child entity's
  arrow follows its parent.
- Arrows use the owning scene's primary camera, including effective position,
  rotation and zoom. Hidden or popped scenes do not draw or call the provider.
- The callback runs only while the overlay is on and the `vectors` contributor's
  `arrows` flag is enabled — a `drawVector` call costs nothing with debug off.
  Toggle with `registry.setFlag("vectors", "arrows", false)`.
- Resolve the registry with `tryResolve`, not `use`, in code that must run
  without `DebugPlugin` — `use` throws on an unregistered service.
- The registration is dropped when the entity's life ends: destroyed, or a pool
  member whose lease ended. A dormant entity (`setActive(false)`) keeps it and
  stops drawing until it is active again.
- Registering per lease in `onAcquire` never accumulates (a new lease retires
  the previous one's), but pair it with the disposer in `onRelease` — otherwise
  the last lease's registration is held until the next lease or pool disposal.
- Arrows draw from the shared `Graphics` pool (`maxGraphics`, default 256).
  Arrows past the pool limit are skipped for that frame.

## Custom Contributors

```ts
import type { Scene } from "@yagejs/core";
import type {
  DebugContributor as BaseDebugContributor,
  HudDebugApi,
  StatsApi,
  WorldDebugApi,
} from "@yagejs/debug/api";

interface DebugContributor extends BaseDebugContributor {
  readonly name: string;
  readonly flags: readonly string[];
  drawWorld?(api: WorldDebugApi): void;
  drawHud?(api: HudDebugApi): void;
  sample?(stats: StatsApi, dt: number): void; // before drawWorld/drawHud; dt in seconds
  dispose?(): void;
}

function drawWorld(api: WorldDebugApi, scene: Scene) {
  api.acquireGraphics(); // DebugGraphics | undefined; topmost visible camera
  api.cameraZoom; // that camera's effective zoom
  const target = api.forScene(scene); // SceneWorldDebugApi | undefined
  target?.acquireGraphics(); // graphics transformed by this scene's primary camera
  target?.cameraZoom; // this scene's effective zoom
  api.isFlagEnabled("flag");
}

function drawHud(api: HudDebugApi) {
  api.addLine("text"); // add HUD line
  api.isFlagEnabled("flag");
  api.screenWidth;
  api.screenHeight;
}
```

`sample` runs every frame the overlay is on, before that contributor's
`drawWorld` and `drawHud`. `stats` is the overlay's shared rolling store
(`push`, `average`, `latest`, `min`, `max`).

`SceneWorldDebugApi` exposes `acquireGraphics(): DebugGraphics | undefined`
and readonly `cameraZoom: number`. `forScene` returns `undefined` for hidden
or popped scenes. Every scene shares the `maxGraphics` limit. The unscoped
methods use the primary camera of the topmost visible scene that has one for input and singleton
diagnostics. Scene targets use the full primary-camera transform regardless
of the game's explicit layer bindings. With no camera, drawing uses identity
and `cameraZoom` is `1`.

Register:

```ts yage-context="scene-enter"
import { DebugRegistryKey } from "@yagejs/debug/api";
import type { DebugContributor } from "@yagejs/debug/api";

class MyContributor implements DebugContributor {
  readonly name = "my-debug";
  readonly flags = ["show-paths"];
}

// In a Scene's onEnter():
const registry = this.service(DebugRegistryKey);
registry.register(new MyContributor());
```

## DebugRegistry

```ts yage-context="context"
import { DebugRegistryKey } from "@yagejs/debug/api";

const registry = context.resolve(DebugRegistryKey);
registry.toggle(); // show/hide
registry.isEnabled(); // boolean
registry.setFlag("contributor", "flag", true); // toggle specific flags
```

## StatsStore

```ts
import { StatsStore } from "@yagejs/debug";

const stats = new StatsStore();
stats.push("updateTime", 16.7); // add sample
stats.average("updateTime"); // rolling average
stats.latest("updateTime"); // most recent
```
