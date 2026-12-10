---
"@yagejs/audio": patch
---

`SoundHandle.scheduled` follows pauses, like `SoundHandle.started`.

- A sound booked for a later start and paused before it (by its channel or by `handle.paused`) stays `scheduled` for as long as the pause lasts, and until it reaches its moved start after the resume. It used to read `false` as soon as the audio clock passed the original start, while the sound had not played.
- `scheduled` and `started` are never both true. At the start instant itself both are false, as before. A sound played without `at`, or with an `at` in the past, is never `scheduled`.
- A sound whose booked stop (`stop(at)`, `release`, a `stopOnComplete` fade) comes at or before its start never plays, so it reads `scheduled: false` from the moment the stop is booked.
- `getDiagnostics().scheduledVoices` counts by the same rule, so it now includes sounds paused before their start.
