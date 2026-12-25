---
"@yagejs-addons/quests": patch
---

Reject `NaN` in `advance` and `setProgress` on active quests before progress or events change. Later updates can still complete the objective.
