---
"@yagejs/core": patch
---

A component's `onDestroy()` now runs through the scene's `ErrorBoundary`, like `onAdd`, `onEnable`, `onDisable` and `update`. Before, it was called bare on `entity.remove()`, at the end-of-frame flush, at scene exit, on pool disposal and on a spawn batch rollback, so a throw from it was not recorded against the component. It is now recorded in `getCallbackErrors()` / `Inspector.getErrors().callbackErrors` as `Component <Class>` with the entity name, logged, and rethrown. A throwing `onDestroy()` still ends that teardown.
