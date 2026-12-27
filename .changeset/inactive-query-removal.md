---
"@yagejs/core": patch
---

Destroying entities now skips repeated query checks for each component after the entity has left its queries. Component removal events still fire.
