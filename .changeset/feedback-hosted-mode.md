---
"@yagejs-tools/feedback": minor
---

Add hosted mode, so a deployed build can save feedback to an always-on
server and coding agents read it back with the CLI.

- `yage-feedback serve --hosted --public-url https://HOST` accepts remote
  clients that send `Authorization: Bearer <key>`. The key comes from
  `YAGE_FEEDBACK_KEY` or `--key-file`, never from an argument, and the server
  refuses to start without one. `--host` sets the bind address (default
  `127.0.0.1`). The server stays plain HTTP behind a TLS proxy and checks
  `Host` (or `X-Forwarded-Host`) against the public URL. Rejected keys are
  rate-limited per client. `startFeedbackServer` takes the matching `hosted`
  and `host` options and reports `listening`.
- `FeedbackPlugin` takes `hosted: true` with an HTTPS `server`. Hosted mode
  changes only the data flow: requests carry the device's key, and a missing
  or rejected key opens the key prompt while the draft is kept. The game
  decides who sees the tool with `enabled`; `hasFeedbackKey(server)` checks
  for a key before the engine starts (including `#yage-feedback-key=KEY` in
  the page URL), and `promptFeedbackKey(server)` asks for one from the game's
  menu. The plugin adds `open()`, `promptKey()`, `forgetKey()`, and `hasKey`.
- On touch screens without hover, in both modes, the controls fold behind one
  button with Freeze / resume beside it, can move between corners, use 44 px
  targets, and offer a tap toggle for multi-select. Mouse devices keep the
  existing row.
- The CLI accepts an HTTPS `--server` and sends `YAGE_FEEDBACK_KEY` as a
  bearer header, so a proxy that injects the header also works. `show`
  downloads a remote screenshot and reports the local path. The hosted
  gallery asks for the key.

Without `--hosted` or `hosted`, the server, Vite plugin, CLI, and UI behave as
before on mouse devices.
