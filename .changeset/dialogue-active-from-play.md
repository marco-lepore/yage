---
"@yagejs-addons/dialogue": patch
---

`isActive()` is `true` from `play()` until the conversation ends or is stopped. It used to read `false` while a blocking command ran before the first line, so a game that freezes the player with it left the player free to move during that command.
