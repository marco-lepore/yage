---
"@yagejs/renderer": minor
---

`unregisterTexture(key, texture?)` takes the texture its caller registered: with it, the key is removed only while it still holds that texture, so an owner's cleanup leaves a later owner's registration in place. It returns whether it removed the key.

- A scene replaced by a fresh instance of itself with a transition registers its keys before the old instance exits. The old instance's `unregisterTexture(key)` used to remove the new instance's textures, and the next lookup threw `Texture "<key>" is not loaded`. Passing the texture fixes that.
- `registerTexture` logs a development warning, once per key, when it replaces a key that holds a different texture. Render-target layers of two live scenes that share a key do not warn.
