---
"@yagejs-tools/pack": patch
---

`yage-pack record` checks the complete shape of an existing build record before replacing it. An unrelated JSON file with matching `schema` and `target` fields stays intact. The writer also refuses an output that changed while it collected build metadata.
