---
"@yagejs-tools/editor": patch
"@yagejs-tools/lab": patch
---

The editor's Play page, the editor's level preview and the lab's blank `setup` scene declare `lighting = true`, so with `LightingPlugin` in the harness they stay lit with its default renderer now that lighting is opt-in per scene.
