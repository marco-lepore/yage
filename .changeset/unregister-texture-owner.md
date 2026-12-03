---
"@yagejs/renderer": minor
---

`unregisterTexture(key, texture?)` takes the texture its caller registered: with it, the key is removed only while it still holds that texture, so an owner's cleanup leaves a later owner's registration in place. It returns whether it removed the key.

- A scene replaced by a fresh instance of itself with a transition registers its keys before the old instance exits. The old instance's `unregisterTexture(key)` used to remove the new instance's textures, and the next lookup threw `Texture "<key>" is not loaded`. Passing the texture fixes that.
- In development, `unregisterTexture(key)` without a texture logs a warning when it removes a key that was registered again with a different texture since it was last unregistered, because it then removes the newer owner's texture. Re-registering a key itself does not warn.
