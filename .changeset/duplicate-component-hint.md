---
"@yagejs/core": patch
---

The `Entity "X" already has component Y.` error from `entity.add()` now names the ways out: a subclass of the component, one `ContainerComponent` (`@yagejs/renderer`) for several visual parts on one layer, or a child entity per part for visuals on different layers or several particle emitters. The message starts with the same sentence as before; an entity still holds one component per exact class.
