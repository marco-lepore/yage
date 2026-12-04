---
"@yagejs/core": minor
---

`Component.listenAction(action, handler)` subscribes a component to an `@yagejs/input` action. Unlike `input.onAction`, the handler is skipped while the component's scene is paused (a `pauseBelow` scene above it, the host inactive with `autoPause`, or `scene.paused`), so the press that closes a pause menu no longer reaches the gameplay below. A press made while paused is dropped, not delivered on resume. The listener is removed when the component is removed or its entity is destroyed, and a throwing handler is reported through the error boundary like any action listener. It throws when the entity is not in a scene or `InputPlugin` is not installed.
