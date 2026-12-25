---
"@yagejs-addons/inventory": patch
---

Sorting keeps oversized restored stacks intact so the bag stays within capacity. Splitting a single-stack item now returns `"indivisible"`. Invalid slot destinations and invalid default stack limits are rejected before items change.

Listeners for a consuming action can read the original stack. Changes to that inventory during the event now throw to prevent consuming the wrong item. Make changes after `invokeAction` returns, or omit `consumes` when the handler manages item removal.
