---
"@yagejs-addons/interaction": patch
---

`Interactor.interact()` and `interact(target)` ignore targets released back to a pool since the last update. A recycled target that comes back in range triggers a fresh change event, even with the same prompt and position.
