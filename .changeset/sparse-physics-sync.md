---
"@yagejs/physics": patch
---

Physics steps and interpolation skip unrelated entities in sparse scenes with independent bodies. Parented bodies still sync in scene order. Interpolation also leaves the transform alone after a call to `PhysicsWorld.removeBody`.
