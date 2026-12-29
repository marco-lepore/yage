# @yagejs-tools/feedback

Runtime feedback for YAGE games (`@yagejs-tools` scope, independently
versioned, NOT in the engine `fixed` group). Freeze the view, comment on the
whole view, entities, or an area, and read each comment with its PNG and
inspector snapshot from the `yage-feedback` CLI. Dev tool: nothing reaches
the game bundle when `enabled` is false.

## Install

```bash
npm install -D @yagejs-tools/feedback
# engine peers, already in a YAGE game (one engine minor per release):
# @yagejs/core, @yagejs/renderer, @yagejs/debug, vite
# optional peer: @yagejs/input (held input is cleared on entry/exit)
```

## Runtime plugin

DOM feedback UI over a real YAGE view. Requires RendererPlugin and DebugPlugin.

```ts yage-context="engine"
/// <reference types="vite/client" />
import { FeedbackPlugin } from "@yagejs-tools/feedback";

const debug = import.meta.env.DEV;
engine.use(
  new FeedbackPlugin({
    enabled: debug, // Same application flag as Engine({ debug }).
    server: "http://127.0.0.1:5212",
    context: () => ({ host: "runtime", experiment: "formation" }),
  }),
);
```

`context` returns finite acyclic JSON, copied once per capture. Exceptions are
attributed through ErrorBoundary. Optional InputPlugin support clears held
input on entry/exit. The plugin acquires the inspector time lease, renders
and copies the canvas without stepping, and displays the immutable image in
a modal HTML dialog. Capture temporarily hides the debug HUD and restores its
previous visibility even if image capture throws. Teardown removes the UI and releases owned time state.

Targets: `global`, `entities` (scene ID, runtime ID, generation, name, bounds),
`area` (image-pixel rectangle). Multiple comments reference one capture.
Resume/re-enter creates a new capture in the same plugin session. Snapshot
camera and world state are evidence; no world-region conversion is inferred.

## Vite plugin

Vite 8: `import { yageFeedback } from "@yagejs-tools/feedback/vite"`;
add `yageFeedback()` to Vite plugins. Omit runtime `server` for automatic
discovery; explicit `server` wins. Dev only, local HTTP only. No production
routes or metadata. Options: `directory` relative to Vite root (default
`.yage/feedback`), `basePath` relative to Vite base (default `/__yage/feedback/`).
Gallery: `<origin><vite-base>__yage/feedback/`; API: gallery URL + `api/`.
Shares Vite's actual port, including port fallback. One owner per storage
directory; shutdown/restart releases ownership. Ignore `.yage/feedback/` in git.

Gallery filters pending (open+ingested), each status, or all; text/entity search;
24 cards/page. Detail includes target outlines, snapshot/context, and history.
Refresh reloads records. Select IDs and copy Codex/Claude skill instructions
with project and full API URL. Clipboard denial offers selectable text. No
read/copy operation mutates status. Agent skill is installed separately.

## CLI

`npx yage-feedback serve --dir PATH [--port 5212] [--origin URL]
[--base-path /] [--project PATH]`,
`npx yage-feedback list [--status STATUS] [--server URL]`, `npx yage-feedback show ID [--server URL]`.
`show` returns JSON with comment, capture (full snapshot/context), absolute
PNG path, and HTTP image path including the API prefix. `--server` accepts
full loopback HTTP or HTTPS base URLs with paths, with or without trailing slash.
`serve --port 0` prints an OS-allocated port. Standalone gallery is API base +
`gallery/`; project defaults to working directory. Stop Vite before opening the
same storage with `serve`. Data remains readable after browser/server
restart. One server per directory. Retries are idempotent; conflicting IDs
reject. Without `--hosted` the server binds loopback. Default allowed cross-origin browsers:
`http://localhost:5173` and `http://127.0.0.1:5173`; repeated `--origin`
replaces them. Set the plugin's `server` to the printed API URL when Vite
does not host feedback.

Lab harnesses can include the same plugin. Pause LabClock first: its play
lease prevents feedback entry. Selection is bounding-box based, with a
searchable multi-select dropdown for overlaps (name/ID/scene filter, 50 results
per page, selection retained across filters). Capture was verified in Chrome/WebGL. External
timers/audio/network are not frozen. Feedback collects evidence and tracks work; it does not apply changes or run an agent.

`enabled: false` mounts no UI or listeners. Compact DOM feedback/freeze controls
support F8/F9. `shortcuts: false` reserves keys for the host. Editable fields
and open dialogs ignore shortcuts.
`shortcuts?: boolean | FeedbackShortcuts`; `true` or omitted uses F8/F9 and F10/Shift+F10.
Example: `shortcuts: { feedback: { code: "KeyF", shift: true },
freeze: { code: "KeyP", shift: true }, stepFrame: { code: "Period" },
stepTenFrames: { code: "Period", shift: true } }`.
`FeedbackShortcut` uses physical `KeyboardEvent.code` and optional boolean
`ctrl`, `alt`, `shift`, `meta`. Modifiers match exactly; omitted means false.
Omitted actions keep defaults; an action set to false disables only its key.
Buttons remain available. Tooltips show bindings. Duplicate bindings reject at
plugin construction. Avoid browser/OS-reserved combinations. Configuration is
copied at construction; edits to the supplied object do not rebind a live plugin.
Frozen view: +1/+10 controls call inspector stepping with its configured delta,
clear held input, and leave time frozen. F10 steps one; Shift+F10 steps ten.
Stepping is blocked while a comment dialog is open or another clock owner holds
a lease. Configured step keys remain reserved outside editable fields/dialogs
even when stepping is unavailable. Captured evidence remains immutable; return to the game before stepping.

## Hosted mode

Feedback from a deployed build (for example on a phone) to a standalone
server on an always-on machine behind HTTPS. Local behaviour is unchanged
without `--hosted`.

```sh
npx yage-feedback serve --hosted --public-url https://feedback.example.com \
  --key-file /srv/yage-feedback/key --dir /srv/yage-feedback/data \
  --origin https://game.example.com [--host 127.0.0.1] [--port 5212] [--base-path /]
```

- Key: `--key-file PATH` (trimmed) or env `YAGE_FEEDBACK_KEY`, never an
  argument; both set is an error. >=32 printable ASCII chars, no spaces
  (`openssl rand -base64 32`). `--hosted` without a key or `--public-url`
  fails; `--public-url`/`--key-file` without `--hosted` fail.
- `--public-url`: HTTPS origin, no path/credentials/query/fragment. Printed
  API URL = origin + `--base-path`. `--host` defaults to `127.0.0.1`;
  non-loopback `--host` without `--hosted` fails.
- Hosted origins default to none: only the public origin (gallery) plus each
  `--origin`. Preflight `OPTIONS` needs no key and allows `Authorization`.
- Every API request: `Authorization: Bearer <key>`, timing-safe compare;
  missing/wrong → `401` (`code: "unauthorized"`, `WWW-Authenticate: Bearer`).
  20 rejections per client per 10 min → `429` + `Retry-After`. Client = last
  `X-Forwarded-For` entry when the peer is loopback or a `--trust-proxy IP`
  (repeatable; `hosted.trustedProxies`), else the peer.
- Server is plain HTTP; TLS ends at the proxy, which forwards paths
  unchanged. Host check: `Host`, or first `X-Forwarded-Host`, must equal the
  public URL's host (`:443` normalized), else `403 invalid-host`.
- The gallery page and script are served without the key and hold no data;
  the gallery asks for the key, stores it in its origin's localStorage, and
  loads screenshots with the header. Upload validation and the 24 MiB limit
  are unchanged.
- `startFeedbackServer({ directory, hosted: { key, publicUrl }, host?, origins?, ... })`
  from `@yagejs-tools/feedback/server`; `server.url` is public,
  `server.listening` is `{ host, port }`.

Runtime plugin: hosted mode changes only the data flow (target server, bearer
key, key prompt, key store). Launcher, comment mode, drafts, retry and the
gallery UI are the same code as local mode. The game decides visibility with
`enabled`; a deployed build includes `DebugPlugin` and turns feedback and
`Engine({ debug })` on only on devices with a key:

```ts yage-context="engine"
import {
  FeedbackPlugin,
  hasFeedbackKey,
  promptFeedbackKey,
} from "@yagejs-tools/feedback";

const server = "https://feedback.example.com/";
const feedbackOn = hasFeedbackKey(server); // also reads #yage-feedback-key=KEY
const feedback = new FeedbackPlugin({
  enabled: feedbackOn, // same value as Engine({ debug })
  hosted: true, // or { keyFromUrl: false }
  server, // required with hosted
});
engine.use(feedback);
// After engine.start(), from the game's own menu:
document.querySelector("#menu-feedback")?.addEventListener("click", () => {
  if (feedbackOn) feedback.open();
  else void promptFeedbackKey(server).then((ok) => ok && location.reload());
});
```

- `hasFeedbackKey(server, { keyFromUrl? }): boolean`: key stored for that
  server; consumes `#yage-feedback-key=KEY` from the page URL (removed from
  the address bar) unless `keyFromUrl: false`.
- `promptFeedbackKey(server): Promise<boolean>`: key prompt without the
  engine; the key is verified against the server before it is stored.
- Plugin: `open()` (any mode), `promptKey()`, `forgetKey()`, `hasKey`.
  `promptKey`/`forgetKey` throw without `hosted`; all no-op when `enabled` is
  false; calls before `engine.start()` throw.
- Key stored per server URL in localStorage (try/catch). Blocked storage: one
  in-memory key per server for the page, shared by `hasFeedbackKey`, the
  plugin and the prompt; `promptFeedbackKey` then also writes
  `#yage-feedback-key=` to the URL so a reload keeps the key.
  **Access key** in the controls changes/forgets it. A 401 on save (wrong or
  missing key) opens the key prompt and keeps the draft; **Retry save** sends
  the new key.
- Touch screens (`(hover: none) and (pointer: coarse)`, both modes, re-checked
  on change): controls fold behind a **Feedback** button with **Freeze /
  resume** beside it; **Move** cycles corners (remembered); targets >=44 CSS
  px; no hover-only controls; **Tap adds to selection** replaces Shift in
  Entities mode. Mouse devices keep the row.

CLI remote: `--server https://...` sends `YAGE_FEEDBACK_KEY` as
`Authorization: Bearer`; a proxy that injects the header works with a
placeholder or no variable. The key is never printed. 401 → exit 1 with a
hint. `show` downloads the PNG to a new private `<tmpdir>/yage-feedback-XXXXXX/<captureId>.png`
(directory 0700, file created exclusively) and reports it as `screenshotPath`. Plain HTTP is accepted only for loopback.

Deploy: `--dir` on a persistent disk, one server per directory, supervisor
restarts it, `SIGTERM` releases the lock. Stale `.server.lock` after a crash:
confirm no server uses the directory (container PIDs repeat), then delete.
Back up by copying the directory (stop or snapshot for an exact copy). Rotate
by replacing the key and restarting. A leaked key reads all comments,
screenshots and snapshots, saves comments, and changes status; no deletes, no
access outside the directory.

## Workflow

open → ingested → addressed → resolved; reopen any non-open comment.
`npx yage-feedback ingest|address|resolve|reopen ID --revision N --by ACTOR
--request-id UUID [--note TEXT] [--server URL]`.
Read `comment.revision` with show first. Reads never acknowledge. Use a new
request UUID for each new action; retry the same action with unchanged args and
UUID. Stale revisions and conflicting reuse fail. `comment.history` retains
actor, server timestamp, note, revision, status change, and request ID.
Upload retries preserve workflow. Legacy open comments read at revision 0
without file writes. An exclusive `.server.lock` guards the directory; after a
crash verify its PID is no longer running before manually removing it.

Uploads can be cancelled with **Cancel save**, **Return to view**, or Escape.
Requests time out after 30 seconds. A pending draft keeps its original capture,
text, target, and request identity when you return to the game; reopen feedback
to retry it. The draft lasts until saved, discarded, or the plugin is destroyed
(including a page reload). Cancellation cannot undo a completed server write.

The server validates PNG checksums and decodes the pixels before saving.
Screenshots must be non-interlaced and contain at most 16,777,216 pixels. The
server accepts only loopback Host headers, including CLI requests without an
Origin header, unless it runs in hosted mode. Object-property order does not affect upload retry identity.

The 0.10 engine packages do not provide the inspector clock leases used for
comment mode, which is why the peer range starts at 0.11.
