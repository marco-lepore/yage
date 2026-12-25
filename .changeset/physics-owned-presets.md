---
"@yagejs/physics": patch
---

Rigid bodies and colliders copy their settings so a change to one instance leaves shared and frozen presets intact. Switching a collider to a sensor now keeps its reported state and spatial queries in agreement when another collider uses the same preset.

`PhysicsWorld.setGravity(x, y)` throws if either component is non-finite and leaves the previous gravity in effect.
