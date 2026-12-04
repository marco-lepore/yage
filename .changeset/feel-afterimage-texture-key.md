---
"@yagejs-addons/feel": patch
---

`feelAfterimage` releases each copy's texture key with the texture it registered, `unregisterTexture(key, texture)`. A copy that ends after something else took its key no longer removes that newer texture, and no longer triggers the renderer's development warning about an unchecked unregister of a replaced key.
