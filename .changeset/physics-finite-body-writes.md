---
"@yagejs/physics": patch
---

`RigidBodyComponent` rejects non-finite writes at the call. `setVelocity`, `setVelocityX`, `setVelocityY`, `applyForce`, `applyImpulse`, `applyTorque`, `setAngularVelocity`, `setPosition` and `setRotation` now throw `RigidBodyComponent.<method>: <name> must be finite, got NaN.` for a `NaN` or `Infinity` argument, before the body changes. Before, the value reached Rapier and surfaced a frame later as a throw from the Transform sync.
