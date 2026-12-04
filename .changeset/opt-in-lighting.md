---
"@yagejs/lighting": minor
---

Lighting is opt-in per scene.

- Breaking: `LightingPlugin` creates a lighting world and a renderer only for a scene that declares `lighting`. `Scene.lighting` is `true | SceneLightingOptions`: `readonly lighting = true` lights a scene with the plugin's `defaultRenderer` and `bounce`, and an options object overrides either; any other value, such as `false` or `null`, throws when the scene enters. A scene that declares none, such as a HUD, a pause menu or the `DebugPlugin` overlay, is not lit, so a `transparentBelow` scene drawn over a lit one no longer multiplies its own ambient-only light buffer over the screen.
- An unlit scene has no lighting world: adding a `LightSource` or `LightOccluder`, or resolving `LightingWorldKey`, throws a "not registered" error whose hint says to declare `readonly lighting = true`, and `LightingWorldManager.getWorld(scene)` returns `undefined`. `LightingWorldManager.getOrCreateWorld(scene)` returns `LightingWorld | undefined` and creates nothing for such a scene. The `"lighting"` Inspector extension lists lit scenes only.
- `defaultRenderer` is the renderer a lit scene gets when it names none, and `ambient` and `bounce` apply to lit scenes.
- Migration: add `readonly lighting = true` to every scene that has lights, occluders or light queries (or keep its existing `lighting` object). A game that configured a `null` renderer as `defaultRenderer` only to keep overlay scenes dark can remove that entry and leave those scenes without `lighting`.
