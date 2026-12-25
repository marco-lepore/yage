---
"@yagejs-tools/pack": patch
---

Android checks require complete quoted values for `applicationId` and `versionName`. A matching prefix in a Gradle expression no longer passes. Build records use `null` for `app.build` when `versionCode` cannot be read as a single decimal integer literal.
