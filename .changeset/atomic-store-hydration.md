---
"@yagejs/core": patch
---

Compound stores now validate and decode every supplied field before updating any leaf. Subscribers see the final state on success. A rejected restore leaves the previous state intact and no longer triggers autosave.
