---
"@yagejs/input": patch
---

`InputConfig.groups`, `InputConfig.preventDefaultKeys`, `InputManager.setGroups` and `InputManager.setActiveGroups` accept readonly arrays, so a groups table, a list of group names or a list of key codes declared `as const` is accepted without a copy, as the `actions` map already was.
