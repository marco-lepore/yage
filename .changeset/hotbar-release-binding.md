---
"@yagejs-addons/hotbar": patch
---

Hotbar now calls `release()` with the original binding as `this`, even when another activation replaces a held action.
