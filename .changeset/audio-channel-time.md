---
"@yagejs/audio": minor
---

Add `AudioManager.channelTime`, `SoundHandle.started`, `AudioManager.random` and the `@yagejs/audio/testing` entry.

- `channelTime(name)` counts the seconds a channel has run since it was created, not counting time it was paused by its own pause or a parent's. Spacing stored in it follows pauses, even after the sounds that set it have ended. Reading an unknown channel returns 0 and does not create it.
- `SoundHandle.started` is true once a sound has played past its booked start, before its booked stop, its end and now; paused time does not count. It keeps its value after the sound ends, so a sound stopped or released before its start stays `false`, even when its end is reported late.
- `random` returns the random service `playRandom` picks with, so addons that vary playback draw from the same seeded service in an offline render.
- `@yagejs/audio/testing` exports `FakeAudioContext`, `fakeBuffer` and fake nodes, for running a real `AudioManager` in Node tests.
