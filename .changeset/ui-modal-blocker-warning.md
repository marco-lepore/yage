---
"@yagejs/core": minor
"@yagejs/ui": minor
---

Make a modal focus scope that swallows presses on other controls visible.

- In development, the first press a modal focus scope's pointer blocker swallows over an interactive element outside the scope logs a warning that names `modal: false`. The check hit-tests the press again without the blocker. A production build adds no listener.
- `inspector.pointer` hits carry `blocker`: `{ scope }` when the point landed on a modal scope's blocker (`scope` is the UI node hosting the scope, or `null` when the host is not a node), and `null` otherwise.
- New `markPointerBlocker`, `unmarkPointerBlocker` and `getPointerBlockerOwner` in `@yagejs/core`, which `@yagejs/ui` uses to mark its blockers for the Inspector.
