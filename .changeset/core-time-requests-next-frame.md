---
"@yagejs/core": minor
---

A `SceneTime` request made during a frame, and a write to `scene.timeScale`, now apply from the next frame, so every entity sees the same time each frame.

Before, `freezeFor`, `scaleBy`, `freezeEntityFor`, `scaleEntityBy` and `release()` changed the scale at once. A request made from a component `update` or a collision callback reached only the entities updated after the caller in that frame, while `elapsed` had already counted the whole frame at the old scale. Each hit-stop requested mid-frame left `elapsed` one frame ahead of the time those entities received, and `fixedElapsed` the same when the request came between two fixed steps of a frame.

Behaviour change:

- A request and a `release()` take effect at the start of the next frame, before `elapsed` advances. A hit-stop starts one frame later for the entities updated after the caller; the frame of the hit runs to its end unscaled for everyone.
- `effectiveScale`, `isFrozen` and `effectiveScaleForUpdates(entity)` report the scale in force for the current frame. `time.freezeFor(0.1); time.isFrozen` reads `false` until the next frame. Tests that drive a `SceneTime` by hand, or that update a system over a mock scene, need one `_tick` after a request or a `scene.timeScale` write before the scale changes.
- A write to `scene.timeScale` follows the same rule. `SceneTime` reads the field once at the start of each frame, so a write during a frame no longer reaches only the entities updated after it. `scene.timeScale = 0; time.effectiveScale` reads the old value until the next frame; `scene.timeScale` itself reads back what was written.
- `elapsed` and `fixedElapsed` always equal the time the scene's entities received.
- A request released in the frame it was made in never takes effect.
- A timed request shorter than a frame holds for one whole frame.
- A duration counts from the frame the request takes effect in, so a timed request made in `onEnter` or between frames holds for its whole duration; before, its first frame was taken off the timer.
- `TimeEffectHandle.active` is `true` from the call and `false` from `release()`, in both cases one frame before the scale changes. `remaining` equals `duration` until the request has been in effect for one frame. `activeLabels` lists the requests whose handle is `active`.
- Scene exit still releases every request at once.
- A scene that resumes partway through a frame (an overlay above it was popped, or `paused` was cleared) starts that frame before its first update. A request or a `timeScale` write made while it was paused is in force for that update, and `elapsed` counts that frame; before, `elapsed` skipped it.
- `scene.timeScale` and `entity.timeScale` reject a value that is not a finite number >= 0. Writing `NaN`, `Infinity` or a negative number throws at the write (`Scene.timeScale: must be a finite number >= 0, got NaN.`) and keeps the previous value; before, the value went into `dt` and `elapsed`. `0` and values above 1 are accepted as before. Both are now accessors, so a subclass cannot redeclare `timeScale` as a field.

When `entity.timeScale` takes effect is unchanged. It is not part of `elapsed`. The engine reads it once per entity at the start of each pass that updates it, so a write takes effect the next time a pass reaches the entity.
