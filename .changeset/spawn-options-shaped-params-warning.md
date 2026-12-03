---
"@yagejs/core": patch
---

`scene.spawn(Class, X)` and `entity.spawnChild(name, Class, X)` now log a dev warning, once per class, when `X` has only `SpawnOptions` fields (`key`, `active`) and the class's `setup()` declares a parameter without a default. Routing is unchanged: `X` is still used as options and `setup()` receives `undefined`. When the setup params type has its own top-level `key`, TypeScript accepts the call as params, so the misrouting was silent before. The warning names the class and the three-argument form to use instead (`spawn(Class, params, options)`, or `spawn(Class, undefined, options)` when no params are meant).
