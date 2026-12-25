---
"@yagejs/core": patch
---

Cancel both frame and fixed-clock processes and slots on a pooled member's owned descendants when its lease ends. Timers on a child such as a fuse can no longer fire against the next lease. Separately pooled children retain their own handles and timers until their leases end.
