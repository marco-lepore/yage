# @yagejs-addons/behavior-tree

## 0.1.0

### Minor Changes

- [#413](https://github.com/marco-lepore/yage/pull/413) [`42c6825`](https://github.com/marco-lepore/yage/commit/42c68255eb2ad068b49e3de8654f8e2c79819f21) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add typed behavior trees with per-entity execution and Inspector diagnostics.
  - Compose actions, instant `call` actions, conditions, remembered or reactive sequences and selectors, parallel branches, guards, waits, timeouts, repeats, retries, inversion, forced results, and reusable subtrees.
  - Add probability gates, weighted choices with failure policies, sampled reaction waits, and cooldowns. Supply constants or typed context callbacks; mounted trees use the scene random generator.
  - Release running actions before replacement work starts, with explicit cancellation reasons and callback errors attributed through YAGE's ErrorBoundary. After a callback throws, every `tick()` throws until the tree is cancelled.
  - Mount with `new BehaviorTreeAgent(definition, context)` on scaled frame or fixed time, or tick the headless `BehaviorTree` runner directly. Inspect active nodes, bounded transition history, sampled values, and callback failures.
  - Save and restore cooldowns as plain JSON with `snapshot()` and `restore()`.
  - Pass live state readers, owner commands, and capability references through one typed context, without copying game state.

### Patch Changes

- Updated dependencies [[`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41)]:
  - @yagejs/core@0.13.0
