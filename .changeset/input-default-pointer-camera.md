---
"@yagejs/input": minor
"@yagejs/renderer": minor
"@yagejs/core": minor
"@yagejs/lighting": patch
---

Pointer world positions use the scene's camera with no setup. `getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the primary camera of the topmost scene on the stack that has an enabled camera, paused or not, so a HUD overlay or a pause menu without a camera of its own reads through the level's camera under it.

- **Behaviour change:** a game that spawns a `CameraEntity` but never called `input.setCamera` now reads world coordinates from these APIs instead of screen coordinates. A scene that called `setCamera(cam)` in `onEnter` and `clearCamera()` in `onExit` gets the same camera without those calls while it is the topmost scene with a camera, including while a pause menu covers it.
- `input.setCamera(camera)` is now an override for a projection of your own, kept until `input.clearCamera()`, which returns to the default camera.
- `@yagejs/renderer`: one rule picks a scene's primary camera: the effectively enabled camera with the highest `priority`, and among equal priorities the one whose entity was created last. `primaryCamera(cameras)` and `compareCameras(a, b)` are exported, and `RendererPlugin.pointerCamera()` returns the pointer camera.
- **Behaviour change (renderer, lighting):** cameras on shared layers are applied in that order, and lighting renders with that camera. Among equal priorities the newest camera entity now wins, where it used to depend on query order, which changed when an entity was deactivated and reactivated.
- `@yagejs/core`: `RendererAdapter` gains an optional `pointerCamera()` and exports `RendererPointerCamera`; input's `CameraLike` is now an alias of it.
