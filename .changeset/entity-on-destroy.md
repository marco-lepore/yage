---
"@yagejs/core": minor
---

`Entity` gains an optional `onDestroy()` hook. Before, an `Entity` subclass could declare `onDestroy()` and it compiled, but nothing called it, so its cleanup never ran. It now runs once when the entity is torn down: at the end-of-frame flush after `destroy()`, when its scene exits, or when a `spawnBatch` rolls back. It runs before the entity's components' `onDestroy`, so `this.scene` and the components are still reachable. A pooled member's release still runs only `onRelease`; `onDestroy` runs when the pool destroys its members. A throw is recorded on the `ErrorBoundary` as `Entity onDestroy hook` and rethrown.
