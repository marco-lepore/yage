---
"@yagejs/input": minor
---

A synthetic input edge injected during a frame now reaches every reader. Until now `fireAction`, `firePointerDown` and the other `fire*` helpers applied at once and were cleared at the end of the frame, so a reader that had already run that frame (an entity updated earlier, a HUD in another scene) never saw the press.

- **Behaviour change:** `fireKeyDown/Up`, `firePointerMove/Down/Up`, `fireWheel`, `fireGamepadButton` (and a trigger's button edge from `fireGamepadAxis`), `fireAction`, and an action source's `setHeld` / `releaseAll` called after the frame's input poll are queued with the browser's events and apply at the next poll: every reader sees the edge in the next frame, and `onAction` and the other listeners fire then. Called before the poll (between frames, from an inspector probe or test, or on a manager with no `InputPlugin`) they still apply at once. Invalid arguments still throw at the call.
- **Behaviour change:** a `fireAction` pulse reads as `isPressed` in one fixed step from fixed-step code, matching `isJustPressed`, instead of in every fixed step of the frame.
