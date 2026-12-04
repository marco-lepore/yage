---
"@yagejs/core": patch
---

`addChild` and `spawnChild` under the name of a destroyed child replace it. Before, a child that was destroyed but not yet flushed kept its slot until the end-of-frame flush, so a respawn under its name in the same tick threw `already has a child named`. The replaced child is detached from the parent at once, so for the rest of the tick its world transform reads as its local transform; it is still torn down at the flush. A name held by a live child still throws.
