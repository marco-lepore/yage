---
"@yagejs/input": minor
---

`InputManager.tryGetPointerPosition()` and `tryGetPointerScreenPosition()` return the primary pointer's position, or `undefined` when no pointer is tracked. `getPointerPosition()` and `getPointerScreenPosition()` still return `Vec2.ZERO` in that case, which reads as a cursor in the top-left corner during keyboard, gamepad or between-touches play.

- Both take `PointerPositionOptions`: `{ consumed: "exclude" }` leaves claimed pointers out (`consumePointer`, UI, virtual controls) and reads the pointer that would be primary without them, so a finger holding an on-screen button does not move the aim. A mouse whose press is claimed reads as absent until its button is released. The default, `"include"`, matches the existing getters. Any other value throws.
- `getPointerPresses()` now throws for a `consumed` value other than `"exclude"`, `"include"` or `"only"`; it used to treat an unknown value like `"include"`.
- The doc comments on the pointer getters point tap-driven code to `getPointerPresses()`.
