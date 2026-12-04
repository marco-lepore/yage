---
"@yagejs/input": minor
---

A synthetic input edge injected during a frame now reaches every reader. Until now `fireAction`, `firePointerDown` and the other `fire*` helpers applied at once and were cleared at the end of the frame, so a reader that had already run that frame (an entity updated earlier, a HUD in another scene) never saw the press.

- **Behaviour change:** `fireKeyDown/Up`, `firePointerMove/Down/Up`, `fireWheel`, `fireGamepadButton`, `fireGamepadAxis` (the value and a trigger's button edge together), `fireAction`, and an action source's `setHeld` / `releaseAll` called after the frame's input poll are queued with the browser's events and apply at the next poll: every reader sees the edge in the next frame, and `onAction` and the other listeners fire then. Called before the poll (between frames, from an inspector probe or test, or on a manager with no `InputPlugin`) they still apply at once, unless an earlier synthetic change is still queued: then they queue behind it, so a release cannot overtake its press. Invalid arguments still throw at the call, and pointer options are copied at the call.
- A focus loss (window blur, hidden page, inactive host) drops queued synthetic key, gamepad and pointer changes, as it releases their held state, and resets synthetic `fireGamepadAxis` values to zero (they used to survive it); `clearPointerButtons()` drops queued synthetic pointer changes. Queued action pulses, action-source changes and wheel edges remain.
- **Behaviour change:** a `fireAction` pulse reads as `isPressed` in one fixed step from fixed-step code, matching `isJustPressed`, instead of in every fixed step of the frame.
