---
"@yagejs/renderer": minor
---

`RendererPlugin.createTexture` takes an `owner` scene: `createTexture(draw, { owner: scene })` destroys the texture when that scene exits, so a scene that bakes its art on every visit no longer leaks a texture per bake.

- The texture is destroyed after the scene's render tree is torn down, together with the drawing it was baked from. A key that still holds it is unregistered; a key a later owner registered stays with that owner.
- The owner must be on the scene stack. A scene that has not entered or has already exited throws, naming the scene, before anything is drawn.
- Destroying an owned texture by hand before the exit is allowed, and unregisters a key still holding it in the same way.
- Without `owner` nothing changes: the game owns the texture and destroys it.
