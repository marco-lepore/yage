---
"@yagejs-addons/dialogue": minor
---

`loadYarn`: the line right before a group of options now stays on screen with
the options. The compiler makes it the `choice` step's prompt (`text`,
`expressions`, `speaker`, `view`, and `meta` with `meta.lastline: true`)
instead of a separate `say` step that the options replaced. Behaviour change:
such a line no longer fires `onLine` / `DialogueLineEvent`, like any choice
prompt. It still plays as its own line first when it has `#voice`, `#speed`,
`#auto`, `#expression`, an inline pause or an inline marker, or when every
option is gated. A line with its own `<<if>>` or `<<once>>` is unchanged.

New `ChoiceStep.promptEffects`: `false` shows the prompt's text without firing
its inline pauses and markers. `loadYarn` sets it on a prompt that repeats a
line that already played, so no marker fires twice.
