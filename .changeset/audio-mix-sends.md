---
"@yagejs/audio": minor
---

Add channel sends and a convolution reverb insert.

- `ChannelConfig.sends` and `setChannelSend(name, target, level, automation?)` copy a channel's output, after its volume, gain and mute, into another channel at a linear level from 0 to 4. `getChannelSend` reads a level and `getDiagnostics().channels[i].sends` lists them. Configured sends may name channels configured later.
- A send to an unknown channel, a level out of range, or a send that would feed a channel back into itself through parents and sends throws before anything changes. Removing a channel removes its sends and every send into it.
- The `convolver` insert renders a registered impulse response. `setInsert(channel, id, { impulse }, { duration })` crossfades from the current reverb to the new one, so changing rooms does not click; the old reverb keeps sounding until its fade ends. An impulse that is not registered, whose sample rate differs from the context's, or that does not have 1, 2 or 4 channels throws before anything changes.
