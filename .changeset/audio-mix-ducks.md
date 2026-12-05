---
"@yagejs/audio": minor
---

Add ducking: lower channels while another channel's sounds play.

- `AudioConfig.ducks` takes rules with a `source` channel (its child channels included), one or more `target` channels, `amountDb`, `attack`, `release`, and optional `hold`, `lead` and `window`.
- The duck is computed from each sound's booked start and expected end, so it lines up with booked sounds and renders offline. Stopping, releasing, changing speed and pausing a source sound or channel recompute it; pausing counts as the sound ending. Pausing a target leaves its duck on the audio clock.
- `duck(target, { amountDb, at?, attack?, hold, release? })` ducks a channel for a fixed time, and `holdDuck(ruleId)` holds a rule down until the returned function is called.
- `getDiagnostics().channels[i].ducks` reports each duck's current gain. Invalid rules, including one whose target plays through its source or whose source plays through a target, throw an authored error when the engine starts, before any node is created.
