---
"@yagejs/core": patch
---

`Component.listenAction` handlers now run only when the component would update: a press is also skipped while the component is not `effectiveEnabled` (disabled, or its entity inactive or pooled), not only while its scene is paused. A skipped press is dropped, not delivered later.
