---
"@yagejs/input": minor
---

`InputManager.rearm(action)` restarts an action's hold-to-repeat schedule from now. Repeats from `isJustPressed(action, { repeat: true })` count from the start of the hold, so a key held into a new context (the key that opened a menu) repeated in it at once; after `rearm` the next repeat comes after `repeatDelay` again. It affects every reader of that action on every clock, adds or removes no press edge, and leaves `getHoldDuration` and `isJustHeldFor` unchanged. An action that is not in the action map throws.
