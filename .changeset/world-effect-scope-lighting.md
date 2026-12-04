---
"@yagejs/lighting": patch
---

The lighting renderers create their overlay layer with `group: "world"`, so the light is part of the scene's world picture: `tree.world.fx` effects cover it, and a HUD drawn above it stays in the UI group. A layer declared with `group: "ui"` must draw above the lighting layer (order 900 unless configured), or creating the lighting layer throws, naming both layers. A scene that declares the lighting layer itself must put it in the world group (`group: "world"`, or a world layer above it); otherwise the renderer throws, naming the layer, instead of drawing the light outside `tree.world`.
