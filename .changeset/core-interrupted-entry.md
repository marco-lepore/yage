---
"@yagejs/core": patch
---

Keep a pending push or replacement from entering a scene after shutdown. Release prepared plugin scopes when an asset loader fails, so the same scene can be retried without losing the previous one. Plugins that started `beforeEnter` receive `afterExit` for this cleanup. Entering a scene already on the stack now rejects before setup.
