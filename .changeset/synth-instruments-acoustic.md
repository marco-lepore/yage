---
"@yagejs-addons/synth": minor
---

Add ten acoustic instruments to the built-in catalogue in `@yagejs-addons/synth/instruments`.

- Sustained, with a sustain loop: `accordion`, `fiddle`, `lowString` (a low bowed string with no vibrato), `mutedTrumpet`, `theatreOrgan` and `whistle`.
- Struck, ringing out: `piano` (over `renderPiano`), `glockenspiel`, `musicBox` and `toyPiano`.
- Each is a `defineInstrument` definition, so it takes the same `frequency`, `seed` and `volume` options with the same checks, works in `SynthPlugin`, a worker and music tracks, and renders the same samples for a seed on the main thread and in the worker.
- The accordion's reeds and the theatre organ's ranks beat a whole number of times per loop at every pitch, so a held note joins its loop in phase.
- An ESM bundle keeps only the instruments it imports by name.

`renderAdditive` takes `vibratoCents` and `scoopCents` for its breath voices, each -1200 to 1200, and throws when the fundamental's highest pitch with them and its 0.9-cent pitch wander reaches 0.45 × the sample rate. Its sustain loop now holds six whole vibrato cycles, so the `flute`, `clarinet` and `organ` loops end a little earlier, and the flute and clarinet no longer jump in vibrato phase at the loop. A harmonic the vibrato would carry to 0.45 × the sample rate is now left out.
