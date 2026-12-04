---
"@yagejs/audio": minor
---

Add channel sends and a convolution reverb insert.

- `ChannelConfig.sends` and `setChannelSend(name, target, level, automation?)` copy a channel's output, after its volume, gain and mute, into another channel at a linear level from 0 to 4. `getChannelSend` reads a level and `getDiagnostics().channels[i].sends` lists them. Configured sends may name channels configured later.
- A send to an unknown channel, a level out of range, or a send that would feed a channel back into itself through parents and sends throws before any node is created. Removing a channel removes its sends and every send into it.
- The `convolver` insert renders a registered impulse response. `setInsert(channel, id, { impulse }, { duration })` loads a new impulse into an idle second convolver and crossfades to it, so changing rooms does not click. An impulse that is not registered, or whose sample rate differs from the context's, throws.
