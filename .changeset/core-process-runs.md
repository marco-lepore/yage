---
"@yagejs/core": patch
---

Settle every reader of a process when its run completes, is cancelled or resets. Keep slot cleanup and update results with their original run across restarts. A throwing completion callback stops before cleanup. Looping processes and slots keep running and carry over any extra time when an update returns `true` on the tick that reaches the duration.
