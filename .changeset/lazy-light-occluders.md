---
"@yagejs/lighting": patch
---

`LightingWorld.levelAt` and `levelGridInto` check light bounds and shadow settings before reading occluders. Both queries still reflect moved walls immediately.
