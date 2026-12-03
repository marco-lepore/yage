---
"@yagejs/core": minor
---

`Entity` gains an optional `onDestroy()` hook. Before, an `Entity` subclass could declare `onDestroy()` and it compiled, but nothing called it, so its cleanup never ran. It now runs once when the entity is torn down: at the end-of-frame flush after `destroy()`, when its scene exits, or when a `spawnBatch` that built it rolls back (an entity the batch only reserved, without running its `setup()`, is skipped). It runs first in the teardown, before the entity leaves its parent and before its components' `onDestroy`, so `this.parent`, the world transform, `this.scene` and the components are still reachable. A pooled member's release still runs only `onRelease`; `onDestroy` runs when the pool destroys its members. A throw is recorded on the `ErrorBoundary` as `Entity onDestroy hook` and rethrown.
