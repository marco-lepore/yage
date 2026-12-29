import { Component, Entity } from "@yagejs/core";
import { defineRoom } from "../../src/index.js";
import { z } from "zod";

export const hz = 60;
export const padX = 3;
const input = z.strictObject({ axis: z.literal([-1, 0, 1]) });
const motion = z.strictObject({
  x: z.int().min(0).max(100),
  vx: z.int().min(-2).max(2),
});
export const track = defineRoom("track-v2", {
  inputMode: "fixed",
  input,
  view: z.strictObject({
    self: z.strictObject({ key: z.string(), motion }),
    others: z.array(z.strictObject({ key: z.string(), x: z.int() })),
    padOwner: z.string().nullable(),
  }),
});
export type Drive = z.infer<typeof input>;
export type Motion = z.infer<typeof motion>;
export type TrackView = ReturnType<typeof track.view.parse>;

// Units per 60 Hz simulation tick. No time, randomness, IO or other entities.
export function move(state: Motion, { axis }: Drive): Motion {
  const vx = axis === 0 ? 0 : Math.max(-2, Math.min(2, state.vx + axis));
  return { x: Math.min(100, Math.max(0, state.x + vx)), vx };
}

// Both scenes use this exact component. Snapshot values never alias mutable game state.
export class Motor extends Component {
  state: Motion = { x: 0, vx: 0 };
  restore(state: Motion) {
    this.state = { ...state };
  }
  step(input: Drive) {
    this.state = move(this.state, input);
  }
}

export class Runner extends Entity {
  motor!: Motor;
  get networkKey() {
    if (!this.key) throw new Error("Every replicated runner needs a key");
    return this.key;
  }
  setup() {
    this.motor = this.add(new Motor());
  }
}
