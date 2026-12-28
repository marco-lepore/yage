import type { ActionMapDefinition, InputManager } from "@yagejs/input";
import type { CoachSession } from "./core/CoachSession.js";

const CONTINUE = "coach-continue";

/** Merge into InputPlugin's actions to start with Enter and gamepad A. */
export const COACH_ACTION_MAP: ActionMapDefinition = {
  [CONTINUE]: ["Enter", "GamepadA"],
};

/** One binding per controller. It can be bound again after disposal. */
export interface InputBinding {
  /** Check isInteractive before handling events outside poll, such as a pointer down. */
  bind(
    input: InputManager,
    session: CoachSession,
    isInteractive: () => boolean,
  ): void;
  /** Called once per active frame, before advancing the card clock. */
  poll(): void;
  /** Release subscriptions on disable or removal. */
  dispose(): void;
  /** Names polled from the game's action map, for development diagnostics. */
  actionNames?(): readonly string[];
}

/** Keep pointer handling and choose the action for tap cards. Use null for pointers alone. */
export function coachControls({
  action = CONTINUE,
}: { readonly action?: string | null } = {}): InputBinding {
  let bound: { poll(): void; dispose(): void } | undefined;
  return {
    actionNames: () => (action === null ? [] : [action]),
    bind(input, session, isInteractive) {
      if (bound)
        throw new Error(
          "coachControls: use a separate binding for each controller",
        );
      if (
        typeof window !== "undefined" &&
        window.matchMedia?.("(pointer: coarse)").matches
      )
        session.setInputKind("touch");
      const offPointer = input.onPointerDown(
        ({ id, type, screenPos: { x, y } }) => {
          if (!isInteractive()) return;
          session.setInputKind(type === "touch" ? "touch" : "mouse");
          if (input.isPointerConsumed(id)) return;
          // Claim before dismissal can remove the host. A released card just observes.
          if (session.blocksAt(x, y)) input.consumePointer(id);
          session.press(x, y);
        },
      );
      // Raw codes select the prompt only. The live action map owns advancement.
      const offKey = input.onKeyDown("*", (code) => {
        if (!isInteractive() || code.startsWith("Mouse")) return;
        session.setInputKind(
          code.startsWith("Gamepad") ? "gamepad" : "keyboard",
        );
      });
      bound = {
        poll() {
          if (
            action !== null &&
            session.active?.dismissOn?.kind === "tap" &&
            input.isJustPressed(action)
          )
            session.advance();
        },
        dispose() {
          offPointer();
          offKey();
        },
      };
    },
    poll() {
      bound?.poll();
    },
    dispose() {
      bound?.dispose();
      bound = undefined;
    },
  };
}
