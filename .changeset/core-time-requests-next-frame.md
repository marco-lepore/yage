---
"@yagejs/core": minor
---

A `SceneTime` request made during a frame now applies from the next frame, so every entity sees the same time each frame.

Before, `freezeFor`, `scaleBy`, `freezeEntityFor`, `scaleEntityBy` and `release()` changed the scale at once. A request made from a component `update` or a collision callback reached only the entities updated after the caller in that frame, while `elapsed` had already counted the whole frame at the old scale. Each hit-stop requested mid-frame left `elapsed` one frame ahead of the time those entities received, and `fixedElapsed` the same when the request came between two fixed steps of a frame.

Behaviour change:

- A request and a `release()` take effect at the start of the next frame, before `elapsed` advances. A hit-stop starts one frame later for the entities updated after the caller; the frame of the hit runs to its end unscaled for everyone.
- `effectiveScale`, `isFrozen` and `effectiveScaleForUpdates(entity)` report the scale in force for the current frame. `time.freezeFor(0.1); time.isFrozen` reads `false` until the next frame. Tests that drive a `SceneTime` by hand need one `_tick` after a request before they read the scale.
- `elapsed` and `fixedElapsed` always equal the time the scene's entities received.
- A request released in the frame it was made in never takes effect.
- A duration counts from the frame the request takes effect in, so a timed request made in `onEnter` or between frames holds for its whole duration; before, its first frame was taken off the timer.
- `TimeEffectHandle.active` is `true` from the call and `false` from `release()`, in both cases one frame before the scale changes. `remaining` equals `duration` until the request has been in effect for one frame. `activeLabels` lists the requests whose handle is `active`.
- Scene exit still releases every request at once.

`scene.timeScale` and `entity.timeScale` are unchanged: they are plain fields read at each use.
