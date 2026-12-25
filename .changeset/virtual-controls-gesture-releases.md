---
"@yagejs-addons/virtual-controls": minor
---

Interrupted touches, hidden controls and disabled controls end their holds without triggering `isJustReleasedByPlayer`. Each control holds actions independently. `clearAll()` frees the controls for new touches, and a finger can roll directly between buttons with `releaseOnLeave` and `pressOnEnter`.

The headless model accepts `pointerUp(id, "cancel")` for interruptions. Its release callbacks receive the reason, and `canClaim` receives whether this finger is rolling from a button on the same overlay.
