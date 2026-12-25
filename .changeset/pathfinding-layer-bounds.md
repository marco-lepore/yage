---
"@yagejs/pathfinding": patch
---

Read each tile layer at its own width when building a navigation grid. On maps with layers of different sizes, walls and movement costs now match their tile coordinates.
