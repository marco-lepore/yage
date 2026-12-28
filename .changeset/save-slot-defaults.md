---
"@yagejs/core": patch
"@yagejs/save": minor
---

Loading a compound store now restores missing leaves to their defaults in the same transaction. Pass `resetMissing: false` to keep current values. Test migrations, damaged payloads, slot changes and failed writes with `@yagejs/save/testing`.
