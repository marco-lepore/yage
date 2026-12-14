# @yagejs-addons/music

Adaptive music through YAGE audio: repeating patterns or songs arranged bar by
bar, multi-sample instruments, arbitrary meter, swing, parameter-controlled
layers that come in on the beat, quantized transitions, phrases and
harmony-following cues.
Recorded and synthesized samples share the same playback path.

```sh
npm install @yagejs-addons/music @yagejs/core @yagejs/audio
```

Install `AudioPlugin` and preload or register the sources before attaching music:

```ts yage-context="entity"
import { MusicComponent } from "@yagejs-addons/music";
const music = entity.add(
  new MusicComponent({
    bpm: 108,
    meter: [3, 4],
    tracks: {
      pulse: { source: "kick", parameter: "intensity", notes: [{ beat: 0 }] },
    },
  }),
);
music.player.setParameter("intensity", 0.7);
```

The component stops on disable and disposes on destroy. Music follows audio time
independently of scene pause and time scale. Explicit player pause holds the beat
and cancels notes; resume continues with the next note. Browser unlock is handled
by `AudioPlugin`.

Song, track, layer and instrument `gain` are linear, from 0 to 16 (+24 dB), so
a value above 1 raises a quiet song or part. Note `velocity` stays 0 to 1.

`@yagejs-addons/music/theory` holds pure helpers for songs written in code:
note names and MIDI, scales and modes, chords, voice leading, `fitToRange`,
`snapToScale`, pattern strings and a seeded melody generator.

[Guide](https://yage.dev/addons/music/) · [API reference](docs/llms/music.md)
