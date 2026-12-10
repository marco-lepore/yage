---
"@yagejs-addons/music": minor
---

Let song, track, layer and instrument gains go above 1.

- `MusicSong.gain`, a track's or layer's `gain` and `MusicInstrument.gain` take a linear gain from 0 to 16 (+24 dB), the range of a channel's gain in `@yagejs/audio`. They were limited to 0–1, so a song or part rendered quietly could not be raised from the song data. A value outside the range or not finite throws from `play`, `transition`, `phrase`, `planMusic` and `MusicComponent`, naming the field, before playback changes.
- Note `velocity` stays 0–1.
- `MusicPlannedNote` gains a `gain` field: the instrument gain above 1, else 1. `volume` stays 0–1 and is unchanged for an instrument gain of 1 or less; the note's level before its layer and song is `volume * gain`.
- The song's and each layer's channel now carry their gain as the channel's gain. The channel's volume holds only the fade: 0 to 1 for a song fading in or out, and the parameter's share for a layer. Before, the volume held the gain times that share, so code reading `getChannelVolume` or `getDiagnostics()` for a song's channels sees the two values apart. An instrument with a gain above 1 plays through a channel of its own under its layer, or under the phrase's channel.
