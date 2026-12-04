---
"@yagejs/input": minor
"@yagejs/renderer": minor
"@yagejs/core": minor
---

Pointer world positions use the scene's camera with no setup. `getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the primary camera (highest `priority`, latest spawned among equals) of the topmost running (not paused) scene that has an enabled camera.

- **Behaviour change:** a game that spawns a `CameraEntity` but never called `input.setCamera` now reads world coordinates from these APIs instead of screen coordinates. A scene that called `setCamera(cam)` in `onEnter` and `clearCamera()` in `onExit` gets the same result without those calls.
- `input.setCamera(camera)` is now an override for a projection of your own, kept until `input.clearCamera()`, which returns to the default camera.
- `@yagejs/renderer`: `RendererPlugin.pointerCamera()` returns that camera.
- `@yagejs/core`: `RendererAdapter` gains an optional `pointerCamera()` and exports `RendererPointerCamera`; input's `CameraLike` is now an alias of it.
