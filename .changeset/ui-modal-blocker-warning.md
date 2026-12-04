---
"@yagejs/core": minor
"@yagejs/ui": minor
---

Make a modal focus scope that swallows presses on other controls visible.

- In development, the first press a modal focus scope's pointer blocker takes over a control outside the scope that listens for a press (a release or a tap) logs a warning naming the point. If that control should stay usable, set `modal: false`; a scope meant to block it, such as a dialog over a menu, can ignore it. The check hit-tests the press again without the blocker. A production build adds no listener.
- `markPointerConsumeContainer(container, policy, { owner })` takes an `owner`: the display object a surface claims the pointer for. `unmarkPointerConsumeContainer` clears it with the policy. A modal focus scope's blocker names its scope's host.
- `inspector.pointer` hits carry `blocker`: `{ owner }` when the point landed on such a surface (`owner` is that element's UI node, or `null` when it is not one), and `null` otherwise.
