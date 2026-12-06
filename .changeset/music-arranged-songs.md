---
"@yagejs-addons/music": minor
---

Arrange songs bar by bar, play multi-sample instruments, and plan songs without audio.

- A `MusicSong` can give `arrange(bar, parameters, random)` instead of `tracks`. The player calls it once per bar, in order, as each bar enters the audio lookahead, and each bar can change its tempo, swing, chords and send levels. Positions, transitions and cues follow the per-bar tempo.
- Arranged songs play `instruments`: several samples, each with its root note. A note plays the nearest root; samples sharing a root take turns; `pitched: false` turns an instrument into a kit. Notes can choose a `layer`, whose gain follows a parameter as a track's does.
- New note and voicing fields: `bend` and `bendTime`, `velocityCurve`, `maxHold`, a per-instrument `humanize` share, and the player option `humanizeVelocity`.
- `planMusic(song, { bars, parameters, seed })` returns the notes a player with the same settings books, without audio.
- A throwing or invalid `arrange` is recorded through the player's `ErrorBoundary` (`MusicComponent` passes the engine's) and rethrown on that scheduler tick; the next tick tries the same bar again.
- `position`, `quantize` and `harmonyAt` never call `arrange`. Past the booked bars they estimate at the last arranged tempo and chord, and they throw for a time or grid that is not finite or is negative.
