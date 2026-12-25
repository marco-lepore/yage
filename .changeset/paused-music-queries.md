---
"@yagejs-addons/music": patch
---

Keep the current key, harmony and song diagnostics at the paused beat, even across a scheduled transition. Passing a time to `keyAt` or `harmonyAt` still queries that time.
