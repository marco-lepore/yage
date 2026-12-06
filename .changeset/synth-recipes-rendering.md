---
"@yagejs-addons/synth": minor
---

Add recipes, rendering control, keymaps and reverb impulses.

- `defineRecipe(name, ({ sampleRate, seed, step, family, random }) => samples)`
  on `/render` makes free-form sound effects. Recipe descriptors are part of
  `SynthSound`; `SynthPlugin({ recipes })`, `serveSynthWorker(instruments,
recipes)`, `renderSynthRecipe` and a new last argument of
  `renderSynthSample`, `renderSynthSound`, `synthBuffer` and `parseSynthSound`
  take the recipe set. A throwing recipe is recorded on the error boundary as
  `"Synth recipe renderer"`.
- Plugin entries `{ sound, ... }` gain `steps` and `families` (recipes only),
  `sampleRate` and `priority`; `variants` is now optional. `synthAlias` names
  a take.
- `startup: "background"` lets engine startup continue while sounds render in
  priority order, each alias registering as it finishes;
  `plugin.whenReady(aliases?)` resolves once they are playable. Background
  failures are reported through the error boundary.
- Keymap entries `{ sound, roots, variants }` render a pitched instrument per
  MIDI root; `synthKeymap(alias, roots, variants)` returns the music addon's
  instrument `samples`.
- `renderReverbImpulse(spec, sampleRate, seed)` and `impulseBuffer`, plus a
  plugin entry `{ impulse, seed }` rendered at the audio context's sample rate.
  Default bands are lowered to 0.45 × the sample rate when they would not
  fit, so the default room renders at every rate; bands the game sets must
  be below half the rate.

Behaviour changes: the `SynthPlugin` constructor now checks the whole
config: alias collisions, entry options (options that don't apply throw
instead of being ignored), instrument and recipe names, and every take's
descriptor against `parseSynthSound`'s limits and, for instruments, the
entry's sample rate. These used to fail at `install` or during rendering.
The plugin `sampleRate` must be 8000–96000. A plugin installs once: a
failed install is final (`getDiagnostics().state` stays `"failed"`), it
rejects pending `whenReady` calls, and a second `install()` throws. A
renderer that destroys the plugin stops rendering and nothing more is
registered. When a worker fails part-way,
the samples it already returned are kept and only the rest render on the
main thread. An instrument render function that returns something other
than a `Float32Array` or loop object throws an authored error.
