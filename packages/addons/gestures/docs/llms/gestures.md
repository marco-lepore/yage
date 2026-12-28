# @yagejs-addons/gestures

`new GestureRecognizer(options?: GestureRecognizerOptions)` handles one input
surface. Install alongside `@yagejs/core`. No listeners, timers or renderer
are created. The game owns hit testing, input consumption and clock choice.
All methods return ordered `readonly GestureEvent[]` snapshots.

- `down(pointer, cssPixelsPerUnit?: number | Vec2Like)` begins a press or
  pinch. The first press captures the scale, default 1. For a fitted canvas,
  divide each dimension of `renderer.virtualCanvasRect` by the matching
  dimension of `renderer.virtualSize`. Supply finite positive ratios.
- `move(pointer)` updates the gesture. `up(pointer)` includes the final
  position even if all motion occurred between updates.
- `advance(dt)` takes finite, nonnegative seconds. Call it once per update.
- `cancel({id, generation}?)` interrupts the matching gesture. Omit the
  argument on input reset, disable, scene exit or a change to the coordinate
  system. An interruption emits `cancel` or `pinchCancel` once. It cannot
  complete a tap or swipe.

A `GesturePointer` has `{id, generation, screenPos: {x, y}, button?}`. Feed
`InputManager.onPointerDown`, `onPointerMove` and `onPointerUp` in order.
Only button 0 starts or ends a gesture. A missing button means 0, and -1
on an up event means cancellation. Ignore consumed presses and cancel if
another handler takes over. A new generation of a tracked ID cancels the
old gesture. Stale moves, releases and cancellations have no effect.

## Recognition

Options are finite and positive. Pixel thresholds use CSS pixels. Event
positions stay in input screen coordinates.

| Option         | Default | Meaning                                       |
| -------------- | ------: | --------------------------------------------- |
| `dragPx`       |       8 | Distance from the press that starts dragging  |
| `holdSeconds`  |    0.45 | Delay before a stationary press emits `hold`  |
| `swipePx`      |      48 | Minimum net displacement of a drag on release |
| `swipeSeconds` |    0.35 | Maximum duration of a swipe                   |

`GestureSingleEvent` carries `type`, `id`, `generation`, `origin`, `screenPos`
and `elapsed` seconds. Release before a hold or drag emits `tap`. A hold
fires once and emits `holdEnd` on release or before `dragStart`. Subsequent
moves emit `drag`. Release emits `dragEnd`, followed by `swipe` for a fast,
long enough drag that never entered a hold.

A second pointer cancels any active drag or hold and starts a pinch.
`GesturePinchEvent` carries `type`, the `first` and `second` contacts,
`center` and `scale` relative to the first nonzero separation. A coincident
start uses scale 1. After `pinchStart`, moves emit `pinch`. Releasing either
finger emits one `pinchEnd` and retires both contacts. Further fingers
during a pinch are ignored.
