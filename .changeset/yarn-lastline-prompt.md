---
"@yagejs-addons/dialogue": patch
---

The line right before a choice now stays on screen with the options. When a
choice has no prompt of its own and follows a `say` whose `meta.lastline` is
`true` (`loadYarn` marks the line before every option group this way), the
session leaves that line's text and chrome as they are instead of clearing
them, and passes the line to the choice presenter as `ChoiceContext.prompt`,
with its speaker and `view`. The line plays once as a normal line, with its
voice, markers, `onLine` and `DialogueLineEvent`. Behaviour change: such a
choice no longer clears the text and nameplate when it appears.
