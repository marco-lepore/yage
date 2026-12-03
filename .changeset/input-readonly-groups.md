---
"@yagejs/input": patch
---

`InputConfig.groups`, `InputManager.setGroups` and `InputManager.setActiveGroups` accept readonly arrays, so a groups table or a list of group names declared `as const` passes in without a copy, as the `actions` map already did.
