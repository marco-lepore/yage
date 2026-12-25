---
"@yagejs-addons/quests": patch
---

On active quests, `advance` and `setProgress` now reject `NaN`, `Infinity` and `-Infinity` before changing progress or emitting events. Both methods still ignore inactive quests.
