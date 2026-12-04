---
"@yagejs/lighting": patch
---

The lighting renderers create their overlay layer with `group: "world"`, so the light is part of the scene's world picture: `tree.world.fx` effects cover it, and a HUD drawn above it stays in the UI group. A layer declared with `group: "ui"` must draw above the lighting layer (order 900 unless configured), or creating the lighting layer throws, naming both layers.
