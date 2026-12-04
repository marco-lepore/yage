import { System, Phase } from "@yagejs/core";
import { InputManagerKey } from "./types.js";

/**
 * Runs at the start of each frame (EarlyUpdate, priority -100).
 * Drains DOM-buffered input events (so action-map edges land before any
 * gameplay system reads them), advances the input elapsed clock, and polls
 * connected gamepads — emitting key-down/key-up edges through the manager so
 * action queries, hold-duration, and `listenForNextKey` all work uniformly
 * across keyboard and gamepad. Synthetic input injected after this point in
 * the frame is queued for the next poll.
 */
export class InputPollSystem extends System {
  readonly phase = Phase.EarlyUpdate;
  readonly priority = -100;

  update(dt: number): void {
    const manager = this.use(InputManagerKey);
    manager._drainInputQueue();
    // `dt` is in seconds; the input clock and hold-duration API are in
    // milliseconds, so convert at this boundary.
    manager._advanceTime(dt * 1000);
    if (manager.isPollingEnabled()) {
      manager._pollGamepads();
    }
    // Readers run from here on, so a synthetic edge made later this frame
    // waits for the next poll instead of reaching only the readers after it.
    manager._markFramePolled();
  }
}
