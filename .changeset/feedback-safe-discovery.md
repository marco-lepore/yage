---
"@yagejs-tools/feedback": patch
---

Opening a Vite game over plain HTTP on another device now leaves local feedback disabled and logs a warning. Disabled plugins skip server discovery entirely. Explicit server URLs still have to pass transport validation.
