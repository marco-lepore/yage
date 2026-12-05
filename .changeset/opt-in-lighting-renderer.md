---
"@yagejs/renderer": patch
---

A sprite given a lit material in a scene with no lighting renderer (one that declares no `lighting`, or selects a `null` renderer) throws an error that says to declare `readonly lighting = true` and make `surfaceLighting()` the scene's renderer, instead of only asking for `surfaceLighting()`.
