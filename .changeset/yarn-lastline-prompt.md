---
"@yagejs-addons/dialogue": minor
---

The line right before a choice now stays on screen with the options. When a
choice has no prompt of its own and the run reached a `say` whose
`meta.lastline` is `true` right before it (`loadYarn` marks the line before
every option group this way), the session leaves that line's text and chrome
as they are instead of clearing them, and passes the line to the choice
presenter as `ChoiceContext.prompt`, with its speaker and `view`. The line
plays once as a normal line, with its voice, markers, `onLine` and
`DialogueLineEvent`. `skip()` while that line is still typing finishes it
first, with its remaining markers firing with `viaSkip`, and then opens the
options. When `skip()` passed over the line, the choice shows it
whole as its prompt, without its pauses, markers, voice or `onLine`.
Behaviour change: such a choice no longer clears the text and nameplate when
it appears.

Signature change: `RunnerHandlers.onChoice` takes a fourth argument, `lineBefore`
(the new `LineBefore` type: the `say` the run reached right before the
choice, shown or skipped, with its speaker; `undefined` when another choice
came in between). A custom `RunnerHandlers` implementation receives it, and a
handler that ignores it keeps working.
