---
"@yagejs/renderer": minor
---

A scene can own the textures it bakes: `createTexture(draw, options?)` on the scene's render tree (`this.use(SceneRenderTreeKey)`) bakes like `RendererPlugin.createTexture` and destroys the texture when that scene exits, so a scene that bakes its art on every visit no longer leaks a texture per bake.

- `SceneRenderTree.createTexture` is new. The scene destroys its bakes after its render tree is torn down, so nothing it drew can still draw them. A scene paused under another keeps them. A code-built `SceneRenderTree` (a test double) needs the new member.
- Destroying a registered texture now unregisters every key that still holds it, for every registered texture: a `createTexture` result, a render target's texture or any other. A key registered again with another texture since stays with that texture. Previously the key kept resolving the destroyed texture.
- `texture.destroy()` on a `createTexture` result now also frees its GPU texture. Before, `destroy()` without `true` freed the drawing but kept the texture's source.
