---
"@yagejs/renderer": patch
---

`textureMask` clips by the texture's alpha. Opaque pixels keep the masked image visible regardless of their color, including after toggling the inverse or resuming a scene mask.
