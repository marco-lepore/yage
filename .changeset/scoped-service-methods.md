---
"@yagejs/core": minor
"@yagejs/renderer": patch
"@yagejs/ui": patch
"@yagejs/physics": patch
"@yagejs/debug": patch
---

Use `Scene.registerScoped` and `Scene.tryResolveScoped` throughout the engine. Plugins that called the internal `_registerScoped` or `_resolveScoped` aliases must use those methods instead. Scoped lookup still returns `undefined` when the service is absent.
