---
"@yagejs/physics": patch
---

Collision and trigger events now stay with the two entities that started the contact. Returning either participant to a pool during a callback skips the remaining handlers for that pair. The next use of the pooled entity no longer receives the previous contact's stop or exit.
