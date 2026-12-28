---
"@yagejs/core": patch
---

Frame and fixed updates now skip scanning entities for processes when no active entity has a `ProcessComponent`. Global and scene processes still run, and entity processes they attach can start on the same pass.

Queries now include components already attached when an entity joins a scene, including entities spawned before the scene enters.
