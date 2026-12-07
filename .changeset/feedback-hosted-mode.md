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
- `FeedbackPlugin` takes `hosted: true` with an HTTPS `server`. Without a key
  on the device it shows nothing; `open()`, `promptKey()`, `forgetKey()`, and
  `hasKey` let the game offer the key prompt from its own menu, and
  `#yage-feedback-key=KEY` in the page URL is read once. The hosted UI is
  sized for touch: one collapsible button that can move between corners,
  44 px targets, and a tap toggle for multi-select. A rejected key keeps the
  draft and offers to change the key.
- The CLI accepts an HTTPS `--server` and sends `YAGE_FEEDBACK_KEY` as a
  bearer header, so a proxy that injects the header also works. `show`
  downloads a remote screenshot and reports the local path. The hosted
  gallery asks for the key.

Without `--hosted` or `hosted`, the server, Vite plugin, CLI, and UI behave as
before.
