---
"@yagejs/renderer": patch
---

Keep factory masks in a sibling container for Pixi leaves. Masks follow transforms and layer moves without adding children to sprites, graphics or text.
