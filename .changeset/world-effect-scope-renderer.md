---
"@yagejs/renderer": minor
---

A scene's world has its own effect scope: `tree.world.fx` grades, blurs or distorts every world layer in one filter pass and leaves the HUD above it alone, in the same scene.

- Each scene's on-screen layers split into two groups. Every layer at or below the topmost world layer is in the world group; every layer above it is in the UI group. A world layer is one with `space: "world"` and no `group`, or one with the new `LayerDef.group: "world"`. `group: "ui"` keeps a world-space layer out of the world group; a `"ui"` layer at or below a world layer throws at creation, naming both. A screen-space layer without a `group` that draws between world layers is in the world group, with one development warning per layer, whether it was declared there or a world layer created later landed above it. `ensureLayer` keeps an existing layer's group and warns in development when the requested `group` differs. `RenderLayer.group` reports the group; canvas and render-target layers are in neither and throw when given one. `LayerGroup` is exported, and `CreateLayerOptions` and `EnsureLayerOptions` take `group`.
- `SceneRenderTree.world` (`SceneWorldLayers`): `fx` (scope `"world"`) puts one filter on the world group's container, so an effect covers every world layer in one pass with no seams where layers overlap; `setMask` / `clearMask` clip the world group; `layers` lists it. Filters apply in the order component, layer, world, scene, screen. `EffectScope` gains `"world"`.
- Breaking: `SceneRenderTree.addLayerEffect` is removed. Use `tree.world.fx.addEffect(...)` for an effect over the world layers, or `tree.get(name).fx.addEffect(...)` for one layer.
- Breaking: `tree.root`'s children are now the two group containers, which hold the layers' containers. Code that walked `tree.root.children` for layers should use `tree.getAll()`. A code-built `SceneRenderTree` (a test double) needs `world` instead of `addLayerEffect`.
- A custom lighting renderer, or any screen-space overlay that belongs to the world picture above the gameplay layers, should create its layer with `group: "world"` so world-scope effects cover it.
