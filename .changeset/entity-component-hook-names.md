---
"@yagejs/core": minor
---

`onAdd`, `onEnable` and `onDisable` are now typed `never` on `Entity`, like `update` and `fixedUpdate`. They are component hooks that nothing calls on an entity, so an `Entity` subclass that declared one compiled and the method never ran. Such a subclass now fails to compile: move the work into `setup()` or into a component the entity holds. An entity's own hooks (`setup`, `onAcquire`, `onRelease`, `onDestroy`) are unaffected.
