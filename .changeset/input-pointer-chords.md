---
"@yagejs/input": patch
---

Mouse buttons now press and release independently when held together. A move that follows a queued press or release reaches listeners after that edge, leaving the pointer at its latest position and the original press position intact.
