---
"@yagejs/input": minor
---

`onWheel` listeners receive a third argument, `WheelInfo`: `deltaMode` (`0` pixels, `1` lines, `2` pages, from `WheelEvent.deltaMode`) and `timeStamp` (`WheelEvent.timeStamp`, in milliseconds). A game can now scale line deltas to pixels and tell a touchpad's stream of small deltas from a mouse wheel's notches. `fireWheel(dx, dy, info?)` takes the same fields, defaulting to pixels and the input clock; a `deltaMode` other than 0, 1 or 2 or a non-finite `timeStamp` throws. `WheelInfo` and `WheelDeltaMode` are exported.
