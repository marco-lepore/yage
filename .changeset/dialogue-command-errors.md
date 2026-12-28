---
"@yagejs-addons/dialogue": patch
---

Dialogue now reports command handlers that throw or return a rejected promise through `onError` and continues the conversation. The engine inspector identifies the command, script and node where it started.
