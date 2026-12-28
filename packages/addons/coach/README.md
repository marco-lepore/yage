# @yagejs-addons/coach

Teach a control while the player uses it. Choose the next lesson from game
state, point at the real control, and save progress when the player succeeds.

```bash
npm install @yagejs-addons/coach @yagejs/core @yagejs/input
```

## Choose and save lessons

```ts
import { createCoach } from "@yagejs-addons/coach";

const coach = createCoach<{ hasRope: boolean }>([
  { id: "move" },
  { id: "climb", after: ["move"], when: (game) => game.hasRope },
]);

coach.begin({ hasRope: false }); // move
coach.complete("move"); // after the player moves
const saved = coach.snapshot(); // ["move"]
coach.restore(saved);
coach.begin({ hasRope: true }); // climb
```

Keep the string array in your game's save. Active cards are temporary.
Use `cancel()` to try the lesson again, `skipAll()` to skip even future
lessons, and `reset()` for replay.

## Point at the control

Install `@yagejs/renderer` for the built-in `CoachView` from
`@yagejs-addons/coach/presenters`. Pass it to a `CoachController` on a HUD
entity. The controller advances the card clock and listens through
`InputPlugin`. Merge `COACH_ACTION_MAP` into the plugin's actions to bind
Enter and gamepad A to `coach-continue`. Use `coachControls({ action: "confirm" })`
as the controller's `input` to reuse an existing action. Call
`controller.session.done()` when the player succeeds.
Use `CoachSession` directly for a custom clock or interface.

The [Coach guide](https://yage.dev/addons/coach/) shows a working switch,
pointer handling, safe areas, accessible motion and cancellation.
