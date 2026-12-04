---
"@yagejs/core": minor
"@yagejs/renderer": patch
"@yagejs/particles": patch
---

The `Entity "X" already has component Y.` error from `entity.add()` now says what to do instead. It names a child entity (`entity.spawnChild(name)`) for the second component. It notes that a subclass beside the base works only for a component that runs its own update, because a system that looks a component up by its class finds the base instance. The message starts with the same sentence as before, and an entity still holds one component per exact class.

- `@yagejs/core`: new optional `static duplicateHint?: string` on `Component`. The error appends the class's hint; subclasses inherit it.
- `@yagejs/renderer`: `VisualComponent` sets a hint pointing to one `ContainerComponent` for several parts on one layer and a child entity for a visual on another layer.
- `@yagejs/particles`: `ParticleEmitterComponent` sets a hint pointing to one child entity per emitter.
