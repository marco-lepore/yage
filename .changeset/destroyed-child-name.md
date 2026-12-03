---
"@yagejs/core": patch
---

A destroyed child gives up its name at once. `addChild` and `spawnChild` under the name of a child that is destroyed but not yet flushed now replace it instead of throwing `already has a child named`. The destroyed child keeps its `parent`, and its world transform keeps following that parent, until the end-of-frame flush tears it down, which leaves the new holder in place. A name held by a live child still throws.
