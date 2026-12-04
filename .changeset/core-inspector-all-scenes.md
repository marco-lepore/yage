---
"@yagejs/core": minor
---

`inspector.getEntities({ allScenes: true })` lists the entities of every scene on the stack, bottom to top, so the gameplay scene under a pause menu or dialog scene is visible too. Without the option it still lists only the active (top) scene. Every `EntitySnapshot`, from `getEntities()` and `getEntity()`, now carries `sceneId`: the Inspector scene id that `getSceneStack()[].id` and `snapshot().scenes[].id` use. New exported type: `InspectorEntitiesOptions`.
