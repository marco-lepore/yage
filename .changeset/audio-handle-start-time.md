---
"@yagejs/audio": minor
---

Add `SoundHandle.startTime` and `AudioManager.random`.

- `startTime` is the audio time a sound starts or started. A pause moves it later by the pause's length, and while the sound is paused it moves with the clock, so `currentTime - startTime` is how long the sound has played. Code that spaces sounds apart can read it instead of keeping its own copy of the time.
- `random` returns the random service `playRandom` picks with, so addons that vary playback draw from the same seeded service in an offline render.
