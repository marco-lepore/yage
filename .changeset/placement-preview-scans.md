---
"@yagejs-addons/placement": patch
---

Moving objects in large layouts takes less work. `PlacementSession.aim` skips searching for attachments when socket snapping is off, and previews preserve the order of changes without repeatedly scanning the layout.
