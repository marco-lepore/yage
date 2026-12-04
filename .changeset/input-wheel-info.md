---
"@yagejs/input": minor
---

`onWheel` listeners receive a third argument, `WheelInfo`: `deltaMode` (`0` pixels, `1` lines, `2` pages, from `WheelEvent.deltaMode`) and `timeStamp` (`WheelEvent.timeStamp`, in milliseconds on the page's `performance.now()` clock). A game can now scale line deltas to pixels and tell a touchpad's stream of small deltas from a mouse wheel's notches. `WheelInfo` and `WheelDeltaMode` are exported.

- **Breaking:** `fireWheel(dx, dy)` becomes `fireWheel(dx, dy, info)`, where `info.timeStamp` is required (same meaning as a browser event's) and `info.deltaMode` defaults to `0`. A `deltaMode` other than 0, 1 or 2 or a non-finite `timeStamp` throws.
