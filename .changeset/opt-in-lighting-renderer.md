---
"@yagejs/renderer": patch
---

A sprite given a lit material in a scene with no lighting renderer (one that declares no `lighting`, or selects a `null` renderer) throws an error that says to declare `lighting` and select `surfaceLighting()`, instead of only asking for `surfaceLighting()`.
