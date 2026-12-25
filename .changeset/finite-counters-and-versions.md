---
"@yagejs/core": patch
"@yagejs/save": patch
---

Reject non-finite counter inputs and save versions before they can become `null` in JSON. Arithmetic overflow from two finite values now stops at the largest finite magnitude and warns once per counter in development.
