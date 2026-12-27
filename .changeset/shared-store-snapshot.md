---
"@yagejs/core": patch
---

Subscribers reading a compound store after the same leaf change now share one serialized snapshot. Each subscription can still be removed independently.
