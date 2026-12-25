---
"@yagejs-addons/inventory": patch
---

Sorting keeps oversized restored stacks intact so the bag stays within capacity. Splitting a single-stack item now returns `"indivisible"`. Invalid destinations are rejected before items change. Quantities and stack limits must be positive safe integers. When loading older saves, `restore` reports stacks above `Number.MAX_SAFE_INTEGER` in `dropped`.

Listeners for a consuming action can read the original stack. Changes to that inventory during the event now throw to prevent consuming the wrong item. Make changes after `invokeAction` returns, or omit `consumes` when the handler manages item removal.
