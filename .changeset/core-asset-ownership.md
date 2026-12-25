---
"@yagejs/core": patch
---

Keep assets in use by a pending `loadAll` available when an earlier owner releases them. A failed batch takes no references and honors deferred releases.

`assets.clear()` invalidates pending batches and scene prefetches. A pending load rejects and a later push of a prefetched scene loads its manifest again.
