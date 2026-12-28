# @yagejs/input

Depends on `@yagejs/core`. Keyboard, mouse, gamepad, and pointer input with action maps.

## Setup

```ts yage-context="engine"
import { InputPlugin } from "@yagejs/input";

engine.use(
  new InputPlugin({
    actions: {
      jump: ["Space", "KeyW"],
      left: ["ArrowLeft", "KeyA"],
      right: ["ArrowRight", "KeyD"],
      fire: ["MouseLeft"],
    },
    groups: {
      gameplay: ["jump", "left", "right", "fire"],
      menu: ["confirm", "cancel"],
    },
    preventDefaultKeys: ["Space", "ArrowUp", "ArrowDown"],
  }),
);
```

Registers `InputManagerKey` in `EngineContext`.

`actions`, `setActionMap(map)` and `loadBindings(map)` take `ActionMapInput`, a
readonly map of action name to key codes, so a shared catalog declared `as
const` or frozen is accepted without a copy:

```ts yage-context="engine"
import { InputPlugin } from "@yagejs/input";

const ACTIONS = { jump: ["Space", "KeyW"], fire: ["KeyJ"] } as const;
engine.use(new InputPlugin({ actions: ACTIONS }));
```

Each call copies every key list, so later rebinding leaves the caller's object
alone. `exportBindings()` returns a fresh mutable `ActionMapDefinition`, ready
to serialize.

**Typing never reaches the action map.** A key press the browser sent to a text
field — a `<textarea>`, a text-accepting `<input>` (which is what `@pixi/ui`'s
text input creates), or a `contenteditable` element — is text: it raises no
action and `preventDefaultKeys` leaves it alone, so a player typing `w` into a
name field does not walk the character. The press belongs to the field it was
sent to even when handling it takes the field off the page, so the Escape or
Enter that ends an edit fires no game action bound to it. Releases always reach
the map, so a key held when the field took focus still ends its action when the
player lets go. Gamepad and pointer input are unaffected.

## InputManager Queries

Read these queries from a component’s `update()` or `fixedUpdate()` after
installing `InputPlugin`. Here `context` is the engine context and `scene` is
the active scene that owns the querying component. Resolve that scene’s clock;
constructing a separate `SceneTime` does not register it with input.

```ts yage-group="manager" yage-context="context,scene"
import { SceneTimeKey } from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";

const input = context.resolve(InputManagerKey);
const clock = scene.use(SceneTimeKey);

// Raw input time (seconds). Scene pause and time scaling do not affect it.
input.getClockTime();

// Pressed state
input.isPressed("jump"); // currently held
input.isJustPressed("fire"); // press edge in the caller's window (see below)
input.isJustReleased("jump"); // release edge in the caller's window
input.isJustReleasedByPlayer("jump"); // same window, only a release the player made

// Press edge plus repeats while held: after 0.35s, then every 0.1s
input.isJustPressed("move-down", { repeat: true });
input.isJustPressed("move-up", {
  repeat: true,
  repeatDelay: 0.5,
  repeatInterval: 0.06,
});

// Hold duration (seconds)
input.getHoldDuration("fire"); // seconds held, 0 if not held
input.isHeldFor("fire", 0.5); // held >= 0.5s

// Tap vs hold — call-site thresholds in seconds, no per-action config
input.isJustHeldFor("fire", 0.5); // hold-start edge: true in the window hold crosses 0.5s
input.isJustTapped("fire", 0.2); // release window, held <= 0.2s (a tap)
input.isJustReleasedAfter("fire", 0.5); // release window, held >= 0.5s
input.getReleaseDuration("fire"); // seconds held, valid only in the release window
// "Release window" = the window in which the action's last held input
// releases — a bound key, mouse button, gamepad button, or synthetic press.
// A chord's partial release reports 0 / false.

// Every duration query takes an optional clock (see below)
input.getHoldDuration("fire", { clock }); // seconds of that scene's simulation time

// Buffered press — consuming query; true once per press within the window
input.consumeBufferedPress("jump", 0.12); // pressed within last 0.12s and unclaimed → claim + true

// Axis/vector
input.getAxis("left", "right"); // -1, 0, or 1
input.getVector("left", "right", "up", "down"); // Vec2 (not normalized)
```

**Edge-query windows.** The seven edge queries (`isJustPressed`,
`isJustReleased`, `isJustReleasedByPlayer`, `isJustHeldFor`, `isJustTapped`,
`isJustReleasedAfter`, `getReleaseDuration`)
resolve against the caller's execution context. Called from frame code
(`update`, listeners, any non-fixed system) the window is the current rendered
frame. Called from fixed-step code (`fixedUpdate`, a `Phase.FixedUpdate`
system) it is the current fixed step: the edges that arrived since the previous
step began. Each context sees an edge exactly once at any display/step rate
ratio. When several steps run in one frame only the first sees it, and an edge
in a frame that runs no step is held for the next step.

**Who ended the hold.** `isJustReleasedByPlayer(action)` answers `true` only
for a release the player made: a key-up, a gamepad button-up, a pointer-button
release, an on-screen control the finger left. It answers `false` for held
state the engine drops on its own — the window losing focus, the page hiding,
the host reporting the app inactive, a pad disconnecting, a cancelled pointer
gesture, `clearAll()`, an action source's `releaseAll()` — and `false` while
the action's group is disabled.
Read it wherever the release commits something the player cannot take back: a
menu confirming the row under the cursor, a charged shot leaving the barrel.
The other release queries (`isJustReleased`, `getReleaseDuration`,
`isJustTapped`, `isJustReleasedAfter`) and the `onActionReleased` listener
report every end of a hold, forced or not.

**Hold-to-repeat.** `isJustPressed(action, options?: PressRepeatOptions)` with
one argument is the press edge alone. With `{ repeat: true }` it is also true
in each window where the hold crosses `repeatDelay + n * repeatInterval`, so
one call covers the press and the repeats a held key produces.

```ts
import type {
  InputClock,
  PressRepeatOptions as BasePressRepeatOptions,
} from "@yagejs/input";

interface PressRepeatOptions extends BasePressRepeatOptions {
  repeat?: boolean; // default false
  repeatDelay?: number; // seconds before the first repeat, default 0.35
  repeatInterval?: number; // seconds between repeats, default 0.1
  clock?: InputClock; // the clock the repeat schedule counts on
}
```

The defaults are exported as `DEFAULT_REPEAT_DELAY` and
`DEFAULT_REPEAT_INTERVAL`. The rate is an argument rather than per-action
state, so two callers can repeat one action at different rates.

- **One edge per query window.** A frame longer than the interval produces one
  edge, not several, so a hitch steps a menu one row.
- **`clock` selects the repeat clock only.** The initial press edge always
  resolves against the caller's frame or fixed-step window. Omit `clock` and
  the repeats count on the raw input clock, which keeps a menu repeating while
  the scene under it is paused. Pass a scene's `SceneTime` to stop the repeats
  with the scene.
- **Gamepad sticks repeat with no extra code.** A stick push past the
  threshold arrives as a `GamepadLeftStick*` key edge, so it carries an
  ordinary hold.
- **Repeats count from the start of the hold.** A key held into a new context
  (the key that opened a menu, still down when the menu reads it) repeats at
  once. `input.rearm(action)` (e.g. in the menu scene's `onEnter`) restarts
  the schedule from now: the next repeat comes after `repeatDelay`. It
  affects every reader of that action on every clock, not only the caller. It produces or removes no press
  edge and leaves `getHoldDuration` / `isJustHeldFor` alone. An action not in
  the action map throws `InputManager.rearm(): unknown action "x".`
- **Validation.** A `repeatDelay` or `repeatInterval` you pass is checked
  whether or not `repeat` is set, so a timing written without the flag still
  reports the bad number. A delay that is not finite or is negative, and an
  interval that is not finite or is not above zero, both throw before any
  state is read and whatever the action's group enablement:

  ```text
  InputManager.isJustPressed: repeatDelay must be a finite number of seconds at or above 0, got -1.
  InputManager.isJustPressed: repeatInterval must be a finite number of seconds above 0, got 0.
  ```

The window and the clock (below) are separate choices: the clock decides how a
duration is measured, the calling context decides which window an edge falls in,
and both apply to `isJustHeldFor`, `getReleaseDuration`, `isJustTapped` and
`isJustReleasedAfter`. A scene clock advances once per frame, so a duration
measured on it does not change between the steps of one frame — a fixed-step
reader sees a crossing in the first step of the frame it lands in.

**Clocks.** Every duration query — the hold-duration family (`getHoldDuration`,
`isHeldFor`, `isJustHeldFor`, `isJustTapped`, `isJustReleasedAfter`,
`getReleaseDuration`) and the `consumeBufferedPress` window — counts on the raw
input clock (`getClockTime()`) by default, which ignores scene pause and time
scale: a charge keeps charging through a pause menu or a `freezeFor`. Pass a
scene's `SceneTime` as `clock` to count on that scene's simulation seconds
instead. The scene clock stops while the scene is stack-paused or frozen and
follows the scene's effective time scale, the same scale physics steps under. It
is scene-wide: an entity excluded from a scale request via `excludeUpdates`, or
with its own `entity.timeScale`, updates at a rate the scene clock does not
follow. Measure that entity's holds from the `dt` its own update receives — the
raw clock is no substitute, since it runs on real time and so ignores
`scene.timeScale` and stack pause too.

```ts yage-context="component"
import { SceneTimeKey } from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";

// Inside a Component or Scene subclass — `use` returns a non-optional clock.
// `scene.tryResolveScoped(SceneTimeKey)` returns `SceneTime | undefined`, which
// the `clock` option does not accept under exactOptionalPropertyTypes.
const input = this.use(InputManagerKey);
const clock = this.use(SceneTimeKey);
input.getHoldDuration("charge", { clock }); // simulation seconds charged
input.isJustHeldFor("charge", 0.5, { clock }); // crossing measured on the scene
input.isJustTapped("charge", 0.2, { clock }); // a tap in simulation seconds
input.consumeBufferedPress("jump", 0.12, { clock });
```

Each clock keeps its own readings, so the same press can be a tap on the scene
clock and a long press on the raw one. `isJustHeldFor` carries a separate
crossing baseline per clock and fires once on each. A hold that began before a
clock was registered starts from zero on that clock rather than reading as not
held, and its release reports only the part measured since — a long press begun
before the scene was entered can read as a tap on that scene's clock. A press
made before registration is not buffered on it at all, and a release that landed
before it carries no length there — `isJustTapped` and `isJustReleasedAfter` are
false rather than treating the missing length as 0.

**Gotcha — a frozen clock measures no hold.** A frozen scene still runs its
components, but its clock does not advance, so a press that starts and ends
inside a `freezeFor` hitstop measures 0 seconds on it: `isJustTapped` reads a
tap and `isJustReleasedAfter` never fires. Read charge releases on the raw clock
if they must work during a freeze.

The input plugin registers the `SceneTime` of every scene the engine enters, and
those are the only clocks accepted. Any other value — a hand-rolled `{ elapsed }`
object, or an exited scene's `SceneTime` — throws.

**Gotcha — a buffered press outlives a pause.** The scene clock stops while the
scene is paused, so a window measured on it never expires there: a jump pressed
just before the pause menu opens still fires on resume, however long the menu
was up. Presses made _during_ the pause are buffered too, unless the action's
group is disabled while the menu is up — an action in no group is always
enabled. The engine holds the press rather than guessing how long is too long.
Discard it in the scene's `onResume` by consuming it and ignoring the result.
One discard covers both cases, since the newest press replaces the stamp:

```ts
import { Scene, SceneTimeKey } from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";

class GameScene extends Scene {
  readonly name = "game";

  onResume() {
    const input = this.use(InputManagerKey);
    // Re-enable first: consumeBufferedPress returns false without claiming when
    // the action is disabled, so the discard would silently do nothing.
    input.enableGroup("movement");
    input.consumeBufferedPress("jump", 0.12, { clock: this.use(SceneTimeKey) });
  }
}
```

An overlay scene discarding the press that opened it measures its window on a
different clock: the one belonging to the scene underneath, because the press
was stamped against that clock before the overlay existed.
`this.use(SceneTimeKey)` on the overlay hands back the overlay's own clock,
which the press is not on. Read the other scene's clock with
`tryResolveScoped`, which returns `undefined` where `Scene.use` would throw:

```ts
import { Scene, SceneManagerKey, SceneTimeKey } from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";

class PauseMenu extends Scene {
  readonly name = "pause";

  onEnter() {
    const input = this.use(InputManagerKey);
    const scenes = this.use(SceneManagerKey);
    const below = scenes.all.find((s) => s.name === "game");
    const clock = below?.tryResolveScoped(SceneTimeKey);
    if (clock) input.consumeBufferedPress("pause", 0.2, { clock });
  }
}
```

## Pointer

```ts yage-group="manager" yage-context="context,scene"
input.getPointerPosition(); // Vec2 in world coords (through the pointer camera, if any)
input.getPointerScreenPosition(); // Vec2 in virtual-space coords
input.isPointerDown(); // primary pointer has any of buttons 0/1/2 held

// Vec2 | undefined: undefined when no pointer is tracked
input.tryGetPointerPosition();
input.tryGetPointerScreenPosition({ consumed: "exclude" }); // skip claimed pointers
```

`getPointerPosition()` / `getPointerScreenPosition()` return `Vec2.ZERO` when no pointer is tracked (keyboard or gamepad play, touch with no finger down), which reads as a cursor at the top-left corner. Use the `tryGet*` pair when there may be no pointer. `PointerPositionOptions.consumed` defaults to `"include"`; `"exclude"` reads the pointer that would be primary if claimed pointers (`consumePointer`, UI, virtual controls) were not tracked, so a finger on an on-screen button does not move the aim. A mouse whose press is claimed reads as absent too, until its button is released. Any other value throws.

A touch is tracked only while the finger is down, so read taps from `getPointerPresses()`, not the primary pointer.

Mouse buttons map to actions: `MouseLeft`, `MouseMiddle`, `MouseRight`. Touch / pen primary contacts fire `MouseLeft` (matches `PointerEvent.button === 0`), so existing click-handler bindings work for taps unchanged.

The singular getters above always report the **primary** pointer (the one the browser flagged `isPrimary`). Multi-touch state is available through `getPointers`.

### Multi-pointer / touch

```ts yage-group="manager" yage-context="context,scene"
import type { PointerInfo } from "@yagejs/input";

input.getPointers(); // readonly PointerInfo[] — one per active mouse / pen / finger
for (const pointer of input.getPointers()) {
  input.getPointer(pointer.id); // PointerInfo | undefined
}

// Down edges retained for the current rendered frame. Claimed presses are
// excluded unless `consumed` is `"include"` or `"only"`.
input.getPointerPresses({ button: 0 }); // readonly PointerPressInfo[]
input.getPointerReleases(); // readonly PointerReleaseInfo[]

// Per-pointer events. Each returns a disposer.
const off = input.onPointerDown((p: PointerInfo) => {
  /* ... */
});
input.onPointerUp((p) => {
  /* fires for pointer release AND pointercancel */
});
input.onPointerMove((p) => {
  /* ... */
});
off();
```

`PointerInfo` carries `{ id, generation, screenPos: Vec2, type: "mouse" | "pen" | "touch", isPrimary: boolean, buttons: ReadonlySet<number>, isDown: boolean, button: number }`. `generation` changes when the browser reuses an id for a new press cycle. Treat the object as an immutable snapshot.

`getPointerReleases(options?)` keeps button releases and cancellations for the same frame, in order, with the same button and consumption filters as presses. Match `id` and `generation`. Each `PointerReleaseInfo` carries the final `screenPos`, `worldPos`, `consumed`, and button state after the edge. For `reason: "release"`, another button can still be down. For `reason: "cancel"`, the cycle ended at its last known point with `button: -1`. Omit the button filter to see cancellations.

`PointerPressInfo` adds `worldPos` and `consumed`. `getPointerPresses()` is the polling API for tap-driven gameplay and addons. It preserves a down edge even when its up or cancel arrives before the frame runs. `screenPos`, `worldPos`, `buttons`, and `isDown` describe the applied down edge; a later pointer move or camera move does not alter the record. The default query excludes consumed presses; a `consumed` value other than `"exclude"`, `"include"` or `"only"` throws.

`button` is the edge that triggered the event: `0`/`1`/`2` for the pressed/released button in an `onPointerDown`/`onPointerUp` listener, `-1` for `onPointerMove`, `pointercancel`-driven up notifications, and `getPointers()`/`getPointer()` snapshots. **In a down/up listener, filter by `p.button`, not `p.buttons`** — down and up listeners run during input drain, before that edge changes `buttons`.

Touch / pen pointers are removed from `getPointers()` once their last button releases (or on `pointercancel`). Mouse pointers persist across click cycles. The `MouseLeft/Middle/Right` action codes are aggregate "any pointer holds this button" — two simultaneous taps holding button 0 emit one down edge, one up edge.

### Pointer coords under responsive fit

Register `RendererPlugin` **before** `InputPlugin`. `InputPlugin` auto-resolves `RendererAdapterKey` (exported from `@yagejs/core`) — the canonical renderer registers itself under that key, so pointer events target its canvas and coordinates route through `canvasToVirtual` with zero config. All downstream consumers (`getPointerScreenPosition`, `getPointerPosition` via camera) see virtual-space pixels regardless of `fit` mode or HiDPI scaling.

```ts yage-context="engine"
import { InputPlugin } from "@yagejs/input";

engine.use(
  new InputPlugin({
    actions: {
      /* … */
    },
  }),
);
```

If input installs before a renderer registers, the resolve silently returns `undefined` and input falls back to raw canvas-relative CSS pixels — correct only when canvas CSS size equals virtual size. Order matters; make sure `RendererPlugin` is used first.

Override `rendererKey` only when you ship a custom renderer registered under a different `ServiceKey<RendererAdapter>`:

```ts yage-context="engine"
import { ServiceKey } from "@yagejs/core";
import type { RendererAdapter } from "@yagejs/core";
import { InputPlugin } from "@yagejs/input";

// The key your custom renderer registers its RendererAdapter under.
const MyCustomRendererKey = new ServiceKey<RendererAdapter>("my-game:renderer");

engine.use(
  new InputPlugin({
    rendererKey: MyCustomRendererKey,
    actions: {
      /* … */
    },
  }),
);
```

### Camera setup for world coordinates

`getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the **pointer camera** with no setup: the primary camera of the topmost scene on the stack that has an enabled camera, paused or not (it follows what is drawn: a HUD overlay or pause menu without its own camera reads through the level's). Primary = highest `priority`; among equals, the camera whose entity was created last (renderer `primaryCamera`). With no camera in any scene on the stack, world coords equal screen coords. `worldPos` uses the camera at the moment of the press.

```ts
import { Scene } from "@yagejs/core";
import { CameraEntity } from "@yagejs/renderer";

class GameScene extends Scene {
  readonly name = "game";

  onEnter(): void {
    this.spawn(CameraEntity, {}); // pointer world reads now go through it
  }
}
```

`input.setCamera(camera)` overrides the pointer camera until `input.clearCamera()`; any `CameraLike` (`screenToWorld(x, y)`) works, for a projection of your own. The default comes from `RendererAdapter.pointerCamera()`, which a foreign renderer registered under `RendererAdapterKey` can implement.

## Listener APIs

`input.onReset(callback: () => void): () => void` subscribes to completed
`clearAll()` resets. It returns a disposer and does not replay on subscription.
Use it to discard custom gesture tracking and pending input after a hard reset.
State is already cleared when callbacks run. A throwing callback is attributed
through ErrorBoundary, rethrown, and stops later reset listeners.
Individual releases, frame clearing, and window blur do not emit this signal.

Disposer-returning hooks for keys, actions, wheel, and (already covered above) pointers. Use these instead of raw DOM listeners — they participate in the action map, group enable/disable, and `consumePointer` gating.

```ts yage-context="context"
import { InputManagerKey } from "@yagejs/input";

const input = context.resolve(InputManagerKey);

// Keys: code-specific or `"*"` for any-key.
const offSpace = input.onKeyDown("Space", (code) => {
  /* fired once per press */
});
input.onKeyUp("Space", (code) => {
  /* once per release */
});
input.onKeyDown("*", (code) => {
  /* fired for every key, useful for rebinding UIs */
});

// Actions: name-based, fires for every binding (keyboard + gamepad + mouse).
input.onAction("fire", (name) => {
  /* rising edge */
});
input.onActionReleased("fire", (name) => {
  /* falling edge */
});

// All return disposers; call to detach.
offSpace();
```

Action listeners honor group enable/disable — a disabled group's actions don't fire, matching `isPressed` / `isJustPressed` behavior. DOM-driven events fire at the next drain after the browser dispatch (see [Frame deferral](#frame-deferral)). Synthetic injection (`fireKeyDown`, `fireAction`, ...) fires listeners during the call when made between frames, and at the next drain when made while a frame runs (see "Which frame a synthetic edge lands in").

**Scene-scoped action listener (core `Component`).** `this.listenAction(action, (name) => void)` from a component: like `input.onAction`, but skipped unless the component would update: skipped while it is not `effectiveEnabled` (disabled, or its entity inactive) or its scene `isPaused` (a `pauseBelow` scene above, host inactive with `autoPause`, `scene.paused`). Removed with the component. A skipped press is dropped, not delivered later. Only action presses are scoped; `onActionReleased`, key, pointer and wheel listeners stay global. Throws without `InputPlugin` or outside a scene. Use it for gameplay and per-scene UI; keep `input.onAction` for global listeners (a mute key) that must fire in every scene state. Dispatch is wrapped by the error boundary like `onAction` (`kind: "Action listener"`).

## Scroll wheel

`wheel` events appear as one-frame action edges (`WheelUp`, `WheelDown`, `WheelLeft`, `WheelRight`) — rebindable like keys, never linger in `pressedKeys`. Direct callback access via `onWheel(fn)` for raw deltas.

```ts
import { Component } from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";

// Add to a scene entity after installing InputPlugin.
class ScrollOffset extends Component {
  x = 0;
  y = 0;

  onAdd() {
    const input = this.use(InputManagerKey);
    this.addCleanup(
      input.onWheel((dx, dy) => {
        input.consumeWheel();
        this.x += dx;
        this.y += dy;
      }),
    );
  }
}
```

`onWheel` listeners get a third argument, `info: WheelInfo` =
`{ deltaMode: 0 | 1 | 2; timeStamp: number }`: the unit of `dx`/`dy` from
`WheelEvent.deltaMode` (pixels, lines, pages; some browsers report a mouse
wheel in lines and a touchpad in pixels) and `WheelEvent.timeStamp` in ms (a
touchpad sends dense small deltas, a wheel separate notches).
`fireWheel(dx, dy, info: { deltaMode?: WheelDeltaMode; timeStamp: number })`
requires `timeStamp` (ms on the page's `performance.now()` clock, as a browser
event's) and defaults `deltaMode` to `0`; a `deltaMode` other than 0/1/2 or a
non-finite `timeStamp` throws.

`consumeWheel()` is valid only while an `onWheel` callback is running. It
throws outside that callback. Each wheel event has its own claim, including
when several wheel events drain in one frame. Wheel-bound actions also enter
the `consumeBufferedPress()` history.

## Frame deferral

DOM-originated keyboard, pointer, and wheel events buffer onto an internal queue and apply at `Phase.EarlyUpdate` via `InputPollSystem`. Action queries (`isJustPressed`, `isJustReleased`) see the edge on the frame _after_ the browser dispatch — single-frame latency, invisible to gameplay reading state at frame start.

```
F0:  browser dispatches `pointerdown`
     -> InputPlugin queues the event
F0:  rAF tick — InputPollSystem drains the queue
     -> UI hit-test
     -> pointer listeners (onPointerDown)
     -> action edges applied (justPressed / mouseAggregate)
F0:  user systems read state
```

Why: any listener that wants to claim the event (`consumePointer`, the renderer's UI hit-test fallback) gets a chance to run before action-map edges fire. Removes the assumption that Pixi must register listeners before YAGE.

A down and an up that reach the queue before the same drain both take effect.
The drain applies queued events in arrival order and a release never clears
the press edge before it, so `isJustPressed` and `isJustReleased` are both
true in one window — the drained frame for frame-phase callers, the next
fixed step to run for fixed-step callers — while `isPressed` is already
false. A driver that sends a press as one down+up pair (Playwright's
`page.keyboard.press`, or `mouse.down()` then `mouse.up()`) needs no delay
between the two.

The window closes at `Phase.EndOfFrame`, where `InputClearSystem` clears the
frame's edge sets. Code that runs between frames — a console snippet, a
`page.evaluate` after the frame completed — is in no window: for input a
frame already drained, it reads `false` for both edges. Sample the edge from
inside the frame (a component that records `isJustPressed("jump")` in its
`update`) and read the record afterwards.

Synthetic injection made between frames (a test, an inspector probe, a standalone manager) applies at once — tests using `fireKeyDown` / `firePointerDown` / `fireGamepadButton` read updated state immediately. Made while a frame runs, it joins this queue and applies at the next drain ("Which frame a synthetic edge lands in"). Tests that drive `dispatchEvent` directly need an explicit `manager._drainInputQueue()` (or a frame step) before assertions.

Synthetic injection also reaches no `@yagejs/ui` element: it writes manager state, while a UI primitive receives clicks as renderer events on its own container. `inspector.pointer` (see the debug package) asks the renderer to deliver a real pointer event, which does reach one.

Held keyboard, gamepad and pointer input is released when the window loses
focus, the page is hidden, or the host reports the app inactive — all three
read from `Host`. The release goes through the normal release paths, and the
browser events queued before that boundary are discarded, along with queued synthetic key, gamepad and pointer changes (`clearPointerButtons()` drops queued synthetic pointer changes); applied `fireGamepadAxis` values reset to zero. Queued action pulses, action-source changes and wheel edges remain. Action-source holds are independent and remain held until
their owner releases them.

## Pointer / wheel consume

Primitives for handler code that wants to claim an event so it doesn't propagate to the action map. Listener notifications still fire (they're explicit user opt-ins); only the gameplay action edges (`MouseLeft`/`Middle`/`Right`, `WheelUp/Down/Left/Right`) are suppressed.

```typescript yage-context="context"
import { InputManagerKey } from "@yagejs/input";

const input = context.resolve(InputManagerKey);
const off = input.onPointerDown((pointer) => {
  input.consumePointer(pointer.id);
  input.isPointerConsumed(pointer.id); // true
});
// Call off() when removing this handler.
```

`consumePointer` lifetime is per-pointer generation: cleared when that cycle's last button releases or on `pointercancel`. A reused browser pointer id starts a new, unclaimed generation. Calling `consumePointer` for an id that is not active throws.

`consumeWheel` is event-scoped and valid only inside the wheel callback that is
claiming the event. UI consume surfaces are checked before wheel action edges,
so scrolling a `UIScrollView` does not also fire wheel-bound gameplay actions.

`consumePointer` also covers **forwarding or replaying a synthetic pointer to the canvas**. A DOM overlay above the canvas (virtual joystick, accessibility overlay, input-replay tooling) that dispatches a synthetic `PointerEvent` so listeners underneath still receive it must pair the dispatch with `consumePointer`, or every forwarded tap leaks into the `MouseLeft/Middle/Right` action edge:

```typescript yage-context="engine"
import { InputManagerKey } from "@yagejs/input";

const input = engine.context.resolve(InputManagerKey);
const overlayEl = document.getElementById("joystick");
const canvas = document.querySelector("canvas");
if (!overlayEl || !canvas)
  throw new Error("Mount the joystick and game canvas first");

const forward = (e: PointerEvent) => {
  // PointerEvent fields are not enumerable: copy them explicitly.
  canvas.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      isPrimary: e.isPrimary,
      clientX: e.clientX,
      clientY: e.clientY,
      button: 0,
      bubbles: true,
      cancelable: true,
    }),
  );
  input.consumePointer(e.pointerId);
};
overlayEl.addEventListener("pointerdown", forward);
// When removing the overlay: overlayEl.removeEventListener("pointerdown", forward);
```

## UI auto-consume

UI pointer presses and wheel input are consumed before gameplay action edges
when the hit element resolves to `consumeInput: true`. Every UI element
inherits the nearest explicit ancestor setting. `UISurface` and `UIRoot`
default to `true`; standalone UI elements with no explicit ancestor do too.
A nearer explicit `false` overrides a consuming parent, and a nearer explicit
`true` consumes inside a transparent subtree. Removing a prop restores
inheritance. Pointer callbacks still run. Clicks are not forwarded to UI
widgets behind the hit element.

```tsx
import { Button, Panel } from "@yagejs/ui-react";

// Render within a mounted UIRoot; pause is the game's pause-menu action.
function PauseButton({ pause }: { pause: () => void }) {
  return (
    <Panel consumeInput={false}>
      <Panel>
        <Button consumeInput onClick={pause}>
          Pause
        </Button>
      </Panel>
    </Panel>
  );
}
```

The renderer's `hitTestUI(x, y)` resolves consumption along the hit display
path. Ordinary game sprites are unregistered and do not consume. A visual with
`interactive: { consumeOnInteraction: true }` explicitly consumes. Raw custom
UI must register a policy or claim input in its handlers.

Custom display containers use the core registry:

```ts
import {
  markPointerConsumeContainer,
  getPointerConsumePolicy,
  isPointerConsumeContainer,
  unmarkPointerConsumeContainer,
} from "@yagejs/core";
import type { PointerConsumePolicy } from "@yagejs/core";
import { Container } from "pixi.js";

const container = new Container();
container.eventMode = "static";
const policy: PointerConsumePolicy = "inherit"; // true | false | "inherit"
markPointerConsumeContainer(container, policy);
getPointerConsumePolicy(container); // own policy, or undefined if unregistered
isPointerConsumeContainer(container); // true only for an explicit true policy
markPointerConsumeContainer(container); // explicit true when policy is omitted
unmarkPointerConsumeContainer(container); // remove the policy, including UI fallback
```

`"inherit"` supplies the standalone UI default of `true` if no explicit
ancestor is found. An entirely unregistered path does not consume. Registration
does not change hit testing: configure `eventMode`, bounds or a hit area, and
pointer handlers on custom containers as needed. Reparenting takes effect on
the next hit test. Floating content inherits from its display parent, not its
React owner. Modal focus blockers explicitly consume the blocked area.

`markPointerConsumeContainer(container, true, { owner })` marks a surface that claims the pointer on another element's behalf; `inspector.pointer` reports `owner` in `hit.blocker`. `unmarkPointerConsumeContainer` clears the owner with the policy.

## SpriteComponent opt-in

Sprites are NOT marked by default — gameplay sprites usually want both Pixi events AND the action map. Opt in via `interactive`:

```ts
import { SpriteComponent } from "@yagejs/renderer";

new SpriteComponent({
  texture: "button.png",
  interactive: { eventMode: "static", consumeOnInteraction: true },
});
```

`consumeOnInteraction: true` adds the sprite to the consume registry for the
component's lifetime.

## Runtime Rebinding

```ts yage-group="manager" yage-context="context,scene"
// Simple rebind
input.rebind("jump", "KeyZ");

// With conflict resolution (only between actions in the same group)
input.rebind("jump", "KeyA", { conflict: "replace" }); // steals from other action
input.rebind("jump", "KeyA", { conflict: "reject" }); // fails if conflict (default)

// Slot-based (replace binding at index)
input.rebind("jump", "KeyZ", { slot: 0 });

// Query bindings
input.getBindings("jump"); // readonly string[]
input.getActionsForKey("Space"); // string[]

// Persistence
const saved = input.exportBindings(); // ActionMapDefinition
input.loadBindings(saved);
input.resetBindings(); // restore defaults
input.resetBindings("jump"); // restore single action
```

`conflict` only governs actions inside the same group. One key left bound to two
actions is a legal map, and a press of that key presses both actions:
`isJustPressed` reads true for each, and each gets its own listener call and
its own buffered-press stamp. Presses are recorded per action name, so
`consumeBufferedPress("dash", 0.15)` claims the dash press and leaves the other
action's press unclaimed for its own consumer. `input.getActionsForKey(code)`
lists every action a key is bound to — check it before a rebind if one key
should drive one action only.

## Action Groups

```ts yage-group="manager" yage-context="context,scene"
input.setGroups({
  gameplay: ["jump", "left", "right", "fire"],
  menu: ["confirm", "cancel"],
});

input.disableGroup("gameplay"); // gameplay actions return false
input.enableGroup("gameplay");
input.setActiveGroups(["menu"]); // only menu active, all others disabled
input.isGroupEnabled("gameplay");
```

Ungrouped actions are always active. An action active in any enabled group remains active.

The `groups` config, `setGroups(groups)`, `setActiveGroups(names)` and the `preventDefaultKeys` config take readonly arrays, so a table declared `as const` is accepted without a copy.

A disabled group still holds its keys: `getActionsForKey(code)` lists them, and a key a host delivers for a disabled action is taken and does nothing.

## The Android Back button

In a Capacitor app with `@yagejs/host-capacitor`, a press of the Android Back button arrives as the key `"BrowserBack"`. Bind it in the action map like any other key: `actions: { back: ["Escape", "BrowserBack"] }`. With no action bound to that key, the press moves the app to the background instead. A screen where Back should leave the app calls `input.unbindKey("back", "BrowserBack")` there.

## Important

Always use `InputManagerKey` for all game input. Do not use raw DOM event listeners (`window.addEventListener("keydown", ...)`) or manual key-tracking sets. The InputPlugin handles action mapping, rebinding, group enable/disable, hold detection, and automatic cleanup. Raw listeners bypass all of this and leak when scenes change.

## Key Listening

For rebinding UI -- intercept the next physical key. Works for keyboard, mouse,
**and gamepad buttons** (polling routes through the same interception path):

```ts yage-group="manager" yage-context="context,scene"
const key = await input.listenForNextKey(); // "KeyZ" / "MouseLeft" / "GamepadA"
input.cancelListen();
```

## Gamepad

Gamepads are polled each frame from `navigator.getGamepads()` and routed
through the same key pipeline as keyboard/mouse, so `isPressed`,
`isJustPressed`, hold-duration, and `listenForNextKey` all work uniformly
across devices. Bind gamepad codes alongside keys in the action map:

```ts
import { InputPlugin } from "@yagejs/input";

new InputPlugin({
  actions: {
    jump: ["Space", "GamepadA"],
    left: ["ArrowLeft", "GamepadDPadLeft"],
    fire: ["MouseLeft", "GamepadRT"],
  },
});
```

### Standard-mapping codes

`GamepadA/B/X/Y`, `GamepadLB/RB/LT/RT`, `GamepadSelect/Start`,
`GamepadLeftStick/RightStick` (clicking the stick),
`GamepadDPadUp/Down/Left/Right`, `GamepadHome`, and physical stick directions
`GamepadLeftStickUp/Down/Left/Right` and
`GamepadRightStickUp/Down/Left/Right`. Stick directions press at 0.5 and
release below 0.375 to avoid repeated edges near the boundary.

A stick push arrives as one of those key edges and carries an ordinary hold,
so a stick direction bound to a movement action works with every press query —
including hold-to-repeat, which a menu gets from
`isJustPressed(action, { repeat: true })` with no stick-specific code. Reach
for `getStick` when you need the analog value itself. Non-standard pads
(`mapping === ""`) expose `GamepadButtonN`, where `N` is the browser button
index (any non-negative integer the runtime emits, e.g. `GamepadButton0`,
`GamepadButton16`).

`GamepadLT`/`GamepadRT` fire as button edges when their analog value crosses
`triggerThreshold` (default 0.5). The analog value is independently available
via `getTrigger`.

### Analog API

```ts yage-group="manager" yage-context="context,scene"
const leftStick = input.getStick("left"); // Vec2 — radial deadzone, magnitude clamped to 1.0
const rightStick = input.getStick("right"); // Vec2
const leftTrigger = input.getTrigger("left"); // number, 0..1
const rightTrigger = input.getTrigger("right");

// Explicit per-pad lookup (couch-co-op style)
const player2Stick = input.getStick("left", { pad: 1 });
```

Reads from the active pad by default. Pass `{ pad: index }` to read only that
physical pad. An absent or idle explicit pad returns zero and never falls back
to synthetic axes.

### Active pad

A single pad is "active" at any time — the most-recently-used controller
auto-promotes via input activity (button press or stick/trigger above its
deadzone). The active pad's own activity keeps it from being reassigned, so
two players each pressing buttons doesn't bounce active back and forth.

```ts yage-group="manager" yage-context="context,scene"
input.getActivePad(); // GamepadInfo | null
const first = input.gamepads()[0];
if (first) input.setActivePad(first.index);
input.setActivePad(null); // clear; analog falls back to synthetic state

const unsubscribe = input.onActivePadChanged((info) => {
  // Replays current state on subscribe; fires on every transition.
  console.log(info ? `Player on pad ${info.index}` : "No controller");
});
```

### Connect / disconnect

```ts yage-group="manager" yage-context="context,scene"
const dispose = input.onGamepadConnected((info) => {
  // Replays currently-known pads on subscribe.
  console.log("Pad", info.index, info.id);
});

input.onGamepadDisconnected((info) => {
  /* pause game / show prompt */
});

input.gamepads(); // synchronous: { index, id }[] from navigator.getGamepads()
```

Browsers gate `gamepadconnected` behind a first button press for security —
freshly-plugged pads won't fire until the user acts. Use `gamepads()` (or a
"press any button" UI hint) when you need ground truth.

### Config

```ts
import { InputPlugin } from "@yagejs/input";

new InputPlugin({
  deadzones: { stick: 0.15, trigger: 0.05 }, // defaults shown
  triggerThreshold: 0.5,
  pollGamepads: true,
});
```

Stick and trigger deadzones must be finite and in `[0, 1)`. The trigger
threshold must be finite and in `(0, 1]`. `fireGamepadAxis` accepts finite
stick values in `[-1, 1]` and trigger values in `[0, 1]`; invalid values throw
before input state changes.

### Synthetic injection (testing + virtual controls)

```ts yage-group="manager" yage-context="context,scene"
input.fireGamepadButton("GamepadA", true); // routes through real path
input.fireGamepadAxis("leftX", 0.7); // stored under synthetic pad

// Pointer injection accepts an optional opts arg for multi-pointer / touch tests.
input.firePointerMove(120, 80);
input.firePointerDown(0);
input.firePointerDown(0, { id: 5, type: "touch", isPrimary: false });
input.firePointerUp(0, { id: 5 });
```

Default `getStick`/`getTrigger` reads use synthetic axes when no pad is active or when the
active pad's own input rests inside its deadzone — an idle plugged-in
controller doesn't mask an actively-deflected virtual stick; a pad past the
deadzone always wins. Explicit `{ pad }` reads never use synthetic axes.
`applyRadialDeadzone(x, y, deadzone): Vec2` (exported)
is the exact dead-zone + rescale curve `getStick` applies — synthetic stick
sources use it to shape their own values with the same response.

### Synthetic action injection (by action name)

Use `fireAction` for a one-frame pulse. For a sustained synthetic device,
create one action source per independent owner. A source cannot release another
source's hold on the same action.

```ts yage-group="manager" yage-context="context,scene"
input.fireAction("attack"); // one-frame pulse: isPressed/isJustPressed true for 1 frame (1 fixed step from fixed-step code)

const touchControls = input.createActionSource();
touchControls.setHeld("attack", true); // in the button’s press handler
touchControls.setHeld("attack", false); // in its release handler
touchControls.releaseAll(); // release every action owned by this source

input.hasAction("attack"); // is the name in the action map? Validate
//   config-sourced names up front instead of
//   catching the throw mid-gesture
```

**Which frame a synthetic edge lands in.** Every `fire*` helper
(`fireKeyDown/Up`, `firePointerMove/Down/Up`, `fireWheel`, `fireGamepadButton`,
`fireGamepadAxis` (value and trigger edge together), `fireAction`) and every action source's
`setHeld` / `releaseAll`:

- called before the frame's input poll (between frames, an inspector probe, a
  standalone `InputManager` with no `InputPlugin`) applies at once and is read
  in the coming frame;
- called after the poll (a component's `update`, a system, a listener running
  in the frame) is queued with the browser's events and applies at the next
  poll. Every reader sees it in the next frame, whatever spawn order or scene
  it runs in; `onAction` listeners fire then too, so a listener that skips
  presses while its scene is paused drops it if the scene pauses first.
  Invalid arguments still throw at the call.
- once one synthetic change is queued, later ones queue behind it even between
  frames, so order is always kept and a release cannot overtake its press.
  Pointer `opts` are copied at the call.

`setHeld(action, true)` throws for an unknown action. Reasserting a hold is
idempotent. A down/up pair before frame clear preserves both edges. Call
`releaseAll()` when the synthetic device is disabled or destroyed.

Action bindings are captured when a physical or synthetic press starts. A map
change affects the next press; it does not retarget a held input. Every
contributing release makes `isJustReleased(action)` true. Duration helpers such
as `getReleaseDuration`, `isJustTapped`, and `isJustReleasedAfter` report only
the release that ends the action's final hold.

For deterministic inspector probes with a real controller plugged in, pair
`new InputPlugin({ pollGamepads: false })` with
`new DebugPlugin({ deterministicSeed: 42 })` so polling can't overwrite injected
state. `setPollingEnabled(false)` flips the same flag at runtime.
