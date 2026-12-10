---
"@yagejs-addons/music": minor
---

Song, track, layer and instrument gains go from 0 to 16.

- `MusicSong.gain`, a track's or layer's `gain` and `MusicInstrument.gain` are linear gains from 0 to 16 (+24 dB), the range of a gain in `@yagejs/audio`, and multiply. A value above 1 raises a song or a part that was recorded quietly. A value outside the range or not finite throws from `play`, `transition`, `phrase`, `planMusic` and `MusicComponent`, naming the field, before playback changes.
- Note `velocity` goes from 0 to 1.
- The song's gain is the gain of the song's channel, and a track's or layer's gain the gain of its layer's channel. The volume of those channels holds the fade: 0 to 1 for a song fading in or out, and the parameter's share for a layer. An instrument's gain is the `gain` of each sound it plays.
- `MusicPlannedNote` reports `volume` (0–1, the velocity after its curve) and `gain` (the instrument's gain), the two values the player passes to `audio.play`.
