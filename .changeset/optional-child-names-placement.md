---
"@yagejs-addons/placement": patch
---

`PlacementCatalogView` spawns its rows as unnamed children, and the built-in views leave their host by reference when they are disposed. Nothing changes on screen. Code that looked a catalog row up by the name `row-<index>` reads it from the catalog root's `children` instead.
