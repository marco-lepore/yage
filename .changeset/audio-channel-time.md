---
"@yagejs/audio": minor
---

Add `AudioManager.channelTime`, `SoundHandle.started`, `AudioManager.random` and the `@yagejs/audio/testing` entry.

- `channelTime(name)` is the audio clock with the channel's paused time removed: every second it was paused by its own pause or a parent's, including a pause in progress. Spacing stored in it follows pauses, even after the sounds that set it have ended. It never goes backwards for a name: a removed and recreated channel, or an unknown one, reads `currentTime`. Reading does not create the channel.
- `SoundHandle.started` is true once a sound has played past its booked start, before its booked stop, its end and now; paused time does not count. It keeps its value after the sound ends, so a sound stopped or released before its start stays `false`, even when its end is reported late.
- `random` returns the random service `playRandom` picks with, so addons that vary playback draw from the same seeded service in an offline render.
- `@yagejs/audio/testing` exports `FakeAudioContext`, `fakeBuffer` and fake nodes, for running a real `AudioManager` in Node tests.
