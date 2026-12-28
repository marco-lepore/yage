# @yagejs-addons/coach

`createCoach<C>(lessons, saved?, options?)` selects once-per-save lessons.
`new CoachSession(options?)` runs one tutorial step at a time.
`new CoachController(options?)` gives a session an entity clock and input.
`new CoachView(options?)` comes from `@yagejs-addons/coach/presenters`.

Install `@yagejs/core` and `@yagejs/input` with the addon. Add
`@yagejs/renderer` for the built-in view. No plugin is required by the
lesson model or standalone session.

## Headless lesson and step

```ts
import { CoachSession, createCoach } from "@yagejs-addons/coach";

const coach = createCoach<{ hasMap: boolean }>([
  { id: "map", when: (game) => game.hasMap },
  { id: "waypoint", after: ["map"] },
]);
const session = new CoachSession({
  onEvent(event) {
    if (event.kind === "dismiss") coach.complete(event.step.id);
    if (event.kind === "cancel") coach.cancel();
  },
});
const lesson = coach.begin({ hasMap: true });
if (lesson) {
  session.show({
    id: lesson.id,
    text: { text: "Open the map." },
    dismissOn: { kind: "tap" },
    armSeconds: 0.3,
  });
}
session.update(0.5); // seconds from the host clock
session.press(100, 50); // consumed, dismissed as a tap
const saved = coach.snapshot(); // ["map"]
coach.restore(saved);
session.dispose();
```

- A `Lesson<C>` has a unique nonblank `id`, optional `when(context)`, prerequisite
  ids in `after`, and finite `priority` (descending, default 0, stable ties).
  Duplicate, reserved or cyclic ids and missing dependencies throw at creation.
- `next(context)` peeks, excluding the active lesson. `begin(context)` returns
  null when busy or nothing qualifies. `complete(id)` requires a known id and
  returns true only for new credit. `cancel()` clears `active` without credit.
  Read `finished` and `isDone(id)`. Options include `errorBoundary`,
  `onLoop(id, starts)` and `loopAfter` (default 3, minimum 2).
- Save the string array from `snapshot()` in the game's own state. `skipAll()`
  includes the reserved `"*"` for future lessons. `restore(ids)` preserves
  unknown saved ids and clears retries and active selection. `reset()` clears
  all progress. Hide a live step first. No step, clock or view is saved.
- Read `session.active`, `pending`, `armed`, and `frame` (null when hidden).
  A standalone session takes `onFrame(frame)` and `onEvent(event)`.
  Pass `errorBoundary` from the scene when using the model or session inside YAGE.
- `show(step)` replaces and cancels. `show(step, { swap: true })` replaces
  within one lesson. Two visible cards share one show/hide pair. A held
  replacement hides the old card and announces the new one when it opens.
- `done()` finishes an action step (default), `complete()` any step as an
  action, including a queued one. `advance(how = "tap")` ends a visible step.
  `hide()` cancels. `dispose()` cancels and retires the session.
- `dismissOn` is `{ kind: "action" }`, `{ kind: "tap" }` or
  `{ kind: "timeout", seconds }`. A tap waits for `armSeconds`. A timeout and
  action bypass arming. `holdWhile()` delays opening, with no time accrued.
  Only blocking and tap steps use `escape: { releaseAfter, nudgeAfter?, end? }`.
  This nudges once at half time by default and then stops blocking and dimming,
  or dismisses as a timeout with `end: true`. Use `nudgeAfter: null` for no
  shake and `escape: null` for no escape. Step pacing overrides defaults.

## Mount an overlay

```ts
import { Engine, Scene } from "@yagejs/core";
import { InputPlugin } from "@yagejs/input";
import { RendererPlugin } from "@yagejs/renderer";
import { COACH_ACTION_MAP, CoachController } from "@yagejs-addons/coach";
import { CoachView } from "@yagejs-addons/coach/presenters";

class Intro extends Scene {
  readonly name = "Intro";
  onEnter() {
    const controller = this.spawn("tutorial").add(
      new CoachController({ presenter: new CoachView(), armSeconds: 0.4 }),
    );
    controller.session.show({
      id: "pan",
      text: { text: "Drag to pan.", touch: "Use one finger." },
      gesture: () => ({
        kind: "drag",
        from: { x: 90, y: 180 },
        to: { x: 280, y: 180 },
      }),
      dim: 0,
      dismissOn: { kind: "timeout", seconds: 5 },
    });
  }
}
const engine = new Engine();
engine.use(
  new RendererPlugin({ width: 400, height: 360, container: document.body }),
);
engine.use(new InputPlugin({ actions: COACH_ACTION_MAP }));
await engine.start();
engine.scenes.push(new Intro());
```

- `CoachController` advances `session` with scaled component seconds. Keep the
  HUD running when pausing gameplay. Each enable creates a session. Disable
  cancels the step, unsubscribes input and disposes the presenter.
- `onEvent` and the entity's `CoachStepEvent` deliver `{ kind, step }`.
  `show` and `hide` bracket visibility. `hide` precedes `cancel` or
  `dismiss` when visible. `dismiss` also carries `how` (action, tap, timeout).
  `blocked` reports a held press on a blocking action or timed step.
  `release` reports escape. Use `onEvent` for cancellation on destruction,
  since a destroyed entity drops events. Your handler decides lesson credit.
- Omit `input` for `coachControls()`. It polls the `coach-continue` action
  for tap cards. Merge `COACH_ACTION_MAP` into InputPlugin's actions for
  Enter and gamepad A. Use `coachControls({ action: "confirm" })` for another
  action name or `coachControls({ action: null })` for pointers alone.
  Remapping the action works at runtime. Game code owns action focus.
- An `InputBinding` replaces the default. Implement
  `bind(input, session, isInteractive)`, `poll()`, `dispose()` and optionally
  `actionNames()`. Gate event handlers on `isInteractive()`. Each controller
  needs its own binding. Set `input: null` to feed `session.press(x, y)` and
  `setInputKind(kind)` manually without InputPlugin.
- `blocking: true` and tap dismissal claim presses outside the padded
  spotlight until release. Forward every unclaimed down to `press(x, y)`.
  After release a tap outside the spotlight can still dismiss an armed card
  while returning false to let the game handle the press. Use `blocksAt(x, y)`
  only to decide ownership on down. Preserve existing drags.
  Use `getPointerPresses()` for unclaimed presses. Install virtual controls
  that must stay usable before the coach. Register raw gameplay listeners
  after it and check `isPointerConsumed(id)`.
- Geometry getters return virtual screen pixels. `target` and `cardNear`
  return `{ x, y, width, height }` or null. `avoid` returns additional
  rectangles. `spotPadding` defaults to 8. `gesture` returns null, tap or hold
  with `from`, or drag or swipe with `from`, `to` and optional `via` points.
  `text` has base `text` plus optional `keyboard`, `gamepad` and `touch` lines.
- `CoachView` ensures the screen layer `coach` at order 1075, above inventory
  and below virtual controls. Options include
  `insets()`, `reducedMotion()`, a partial `theme`, `drawHand` and `drawCard`
  (return true to retain labels). Read `cardRect` for the placed bounds.
  A custom `CoachPresenter` implements `mount(host)`, `render(frameOrNull)`,
  `dispose()`. Reuse `coachCardLines`, `coachGestureBounds`, `coachGesturePose`
  and `placeCoachCard` from the root for a custom view.
