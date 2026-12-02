---
"@yagejs/renderer": minor
---

`RendererConfig.backgroundColor` accepts `"transparent"`: the canvas is cleared to transparent pixels, so under `letterbox` the page behind the canvas (a CSS background, a texture, a frame around the play area) shows in the bars. The play area is cleared too, so a scene paints its own background. An explicit `pixi.backgroundAlpha` still wins. A `backgroundColor` that is neither a finite number nor `"transparent"` now throws when the plugin is constructed, naming the value.
