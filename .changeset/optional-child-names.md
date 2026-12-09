---
"@yagejs/core": minor
---

A child entity no longer needs a name, and `entity.children` is a set.

- Unnamed forms: `entity.spawnChild(Class, params?, options?)`, `entity.spawnChild(options?)`, `entity.addChild(child)` and `batch.addChild(parent, child)`. A string first argument is the child's name; anything else is an unnamed spawn. An unnamed child is a full child: it follows the parent's transform and activeness, is destroyed with it, joins a sort group and a spawn batch like a named one. `getChild` and `tryGetChild` do not find it; keep the returned reference. Use this for children spawned repeatedly (rows, markers, sparks) instead of inventing a name per child.
- `entity.removeChild(child)` detaches a child by reference and throws when the entity is not a child of this one. `removeChild(name)` is unchanged.
- `entity.childName` reads the name an entity holds under its parent, or `undefined` for an unnamed child and for an entity with no parent. The Inspector's `WorldEntitySnapshot` reports it as `childName`, absent when there is none.
- **Breaking:** `entity.children` is a `ReadonlySet<Entity>` of every child, named and unnamed. It was a `ReadonlyMap<string, Entity>`. Migrate `children.get(name)` to `tryGetChild(name)` (or `getChild(name)`, which throws), `children.has(name)` to `tryGetChild(name) !== undefined`, `for (const [name, child] of children)` to `for (const child of children)` reading `child.childName`, and `children.keys()` to `[...children].map((child) => child.childName)`. `children.values()` and `children.size` still work.
- A named child keeps its rule: a name holds one live child, and a destroyed holder is still replaced in the same tick. The error for a name a live child holds now names the ways out: `Entity "Fighter" already has a live child named "cracker". A name holds one child. For children spawned repeatedly, omit the name (spawnChild(Class, params)) and keep the returned reference; to reuse the name, destroy() or removeChild() the current holder first.`
- The dev warning for an options-shaped object routed past a `setup()` parameter prints the `spawnChild` form that was called, named or unnamed.
