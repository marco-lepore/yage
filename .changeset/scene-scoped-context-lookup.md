---
"@yagejs/core": minor
---

`EngineContext.resolve` and `tryResolve` report a scene-scoped key instead of missing it.

- Breaking: `tryResolve` throws for a key declared with `scope: "scene"` that is not registered on the engine context. It used to return `undefined`, so `scene.context.tryResolve(LightingWorldKey)?.setAmbient(0.14)` did nothing, although the scene had the service. Use `scene.use(key)` or `Component.use(key)`, or `scene.tryResolveScoped(key)` when the service may be absent.
- `resolve` already threw for such a key. Its error now names those lookups in place of the key's `missingHint`.
- `Component.use` of a scene-scoped key that resolves nowhere throws the same error as `Scene.use`, which names the scene.
