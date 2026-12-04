import { ServiceKey } from "../EngineContext.js";
import type {
  InputStateSnapshot,
  InspectorGamepadAxisKey,
  InspectorPointerOpts,
} from "../Inspector.js";

/**
 * The slice of `@yagejs/input`'s `InputManager` that core reaches: the
 * Inspector's input probes and `Component.listenAction`.
 */
export interface InputManagerRuntime {
  fireKeyDown(code: string): void;
  fireKeyUp(code: string): void;
  firePointerMove(x: number, y: number, opts?: InspectorPointerOpts): void;
  firePointerDown(button?: 0 | 1 | 2, opts?: InspectorPointerOpts): void;
  firePointerUp(button?: 0 | 1 | 2, opts?: { id?: number }): void;
  /** `code` is a gamepad code string (e.g. `"GamepadA"`, `"GamepadLT"`). */
  fireGamepadButton(code: string, pressed: boolean): void;
  fireGamepadAxis(side: InspectorGamepadAxisKey, value: number): void;
  fireAction(name: string): void;
  clearAll(): void;
  snapshotState(): InputStateSnapshot;
  onAction(name: string, fn: (name: string) => void): () => void;
}

// @yagejs/input owns this service id (`InputManagerKey`). Declared once here
// so core reaches the input manager without a runtime dependency on input.
// Exported in a separate statement: the declaration is a re-declaration, not
// the owner, which the service-key ownership check reads from `export const`.
const InputManagerRuntimeKey = new ServiceKey<InputManagerRuntime>(
  "inputManager",
);
export { InputManagerRuntimeKey };
