---
"@yagejs/physics": patch
---

`RigidBodyComponent` rejects non-finite writes at the call. `setVelocity`, `setVelocityX`, `setVelocityY`, `applyForce`, `applyImpulse`, `applyTorque`, `setAngularVelocity`, `setPosition` and `setRotation` now throw `RigidBodyComponent.<method>: <name> must be finite, got NaN.` for a `NaN` or `Infinity` argument, before the body changes. Before, the value reached Rapier and surfaced a frame later as a throw from the Transform sync.

The core docs now say that a frozen scene (a freeze request, `timeScale = 0`, or a ×0 entity request) still calls `update` and `fixedUpdate` with `dt = 0`, and that input edges belong to the rendered frame, so a component that returns early on `dt === 0` before reading input loses presses.
