---
"@yagejs/renderer": patch
---

Warn in development builds when a visual's render object was moved, rotated or scaled outside its entity's `Transform`. `DisplaySystem` overwrites the render object's pose from the `Transform` every frame, so such a write (including setting the Pixi object's `width` or `height`) was silently lost. The warning fires once per component, names what changed, and points to `modifiers.addTransform()` for a render-only offset. Production builds skip the check.
