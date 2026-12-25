---
"@yagejs/core": patch
---

Report a throwing blueprint builder against its entity and scene through the error boundary. Blueprint overloads of `spawn` and `spawnChild` now carry the same deprecation notice as `defineBlueprint`. Existing blueprints still run.
