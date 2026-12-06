---
"@yagejs-addons/synth": minor
---

Add rendering building blocks on `/render`.

- `renderPiano`, `renderBowed` (with a phase-matched sustain loop) and
  `renderSynth` (subtractive: oscillators with unison and pulse width, a sub,
  a pitch envelope, an enveloped resonant low-pass, drive).
- Effect blocks that mix into a recipe's buffer from a start time: `addTone`,
  `addThump`, `addNoise`, `addClick`, `addPing` with `synthMaterials` and
  `ringPartials`, `addGrains`, `addTear` and `addChirp`.
- `loudestWindowRms` and `normalizeLoudness`.
- `timeStretch`, which changes a sound's length without changing its pitch.
- A `whiteNoise` instrument: a loopable white noise bed beside `pinkNoise`
  and `brownNoise`.

The kick and brush tap now render their thump with `addThump`; their samples
are unchanged.
