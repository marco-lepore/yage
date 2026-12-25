---
"@yagejs/core": patch
---

Settle every reader of a process when its run completes, is cancelled or resets. Keep slot cleanup and update results with their original run across restarts. A throwing completion callback stops before cleanup. Looping slots now stay active when an update finishes on the duration boundary.
