---
"@yagejs/renderer": minor
---

`RendererPlugin.createTexture` takes a `resolutionScale` option: the texel density as a multiple of the renderer's resolution, as on `RenderTargetOptions`. A texture shown larger than one canvas pixel per texel (a scaled-up sprite, a camera zoom, a fit scale above 1) can be baked denser instead of soft, and the redraw after a lost graphics context keeps the same density.

- `CreateTextureOptions` gains `resolutionScale?: number` (default `1`); it throws unless finite and above zero.
- `width` and `height` are now optional so `resolutionScale` can be given without a size; they still come together, and one without the other throws.
