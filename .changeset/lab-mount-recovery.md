---
"@yagejs-tools/lab": patch
---

After a scenario rebuild fails, Lab refuses to run `drive()` on a stale or partially initialized scene, even when the controls did not change. Retry with `{ rebuild: true }` after fixing the scenario.
