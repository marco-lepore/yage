import {
  Component,
  Engine,
  Entity,
  ErrorBoundaryKey,
  Phase,
  Scene,
  System,
  SystemSchedulerKey,
} from "@yagejs/core";
import type { RoomContract } from "../index.js";
import { checkCount, invoke } from "./checked.js";
import type { Frame, Step } from "./link.js";

export interface Player<I> {
  readonly id: string;
  /** Sampled once before each fixed step. Undefined on a missing or expired input. */
  readonly input: I | undefined;
}
export interface RoomContext<I> {
  readonly players: ReadonlyMap<string, Player<I>>;
  readonly engine: Engine;
}

export interface RoomHooks<I, V> {
  onPlayerJoin?(player: Player<I>): void;
  /** Invoked once per admitted player, before engine teardown even without another tick. */
  onPlayerLeave?(player: Player<I>): void;
  viewFor(playerId: string): V;
}
export interface SimulationOptions<I, V> {
  /** Fixed steps per second. Defaults to 60. */
  tickRate?: number;
  /** Defaults to 32. Match the fixed client's in-flight limit. */
  maxPending?: number;
  /** Expiry of latest-value input in elapsed milliseconds. Defaults to 250. */
  inputTimeoutMs?: number;
  /** Called before engine.start(). Install simulation plugins or seed the scene RNG here. */
  configure?: (engine: Engine) => void | Promise<void>;
  create: (context: RoomContext<I>) => (Scene | Component) & RoomHooks<I, V>;
}

/** An authenticated seat. Retire this handle on disconnect. */
export interface Seat<V> {
  /** False for a malformed packet, sequence gap, full queue or retired seat. */
  receive(packet: unknown): boolean;
  /** Undefined before the join step or after leave. */
  snapshot(): Frame<V> | undefined;
  leave(): void;
}
export interface Simulation<I, V> extends RoomContext<I> {
  join(playerId: string): Seat<V>;
  tick(elapsedMs: number): void;
  destroy(): void;
}

// Both component-only and full scene rooms use the same YAGE scheduler.
class Match extends Entity {
  setup(component: Component) {
    this.add(component);
  }
}
class MatchScene extends Scene {
  readonly name = "match";
  constructor(private readonly component: Component) {
    super();
  }
  onEnter() {
    this.spawn(Match, this.component, { key: "match" });
  }
}
class RoomInputSystem extends System {
  readonly phase = Phase.FixedUpdate;
  readonly priority = -100;
  constructor(private readonly latch: () => void) {
    super();
  }
  update() {
    this.latch();
  }
}

interface Slot<I> {
  id: string;
  input: I | undefined;
  latest: I | undefined;
  receivedAt: number;
  queue: Step<I>[];
  consumed: number;
}

export function checkSimulationOptions<I, V>(options: SimulationOptions<I, V>) {
  checkCount("tickRate", options.tickRate ?? 60);
  checkCount("maxPending", options.maxPending ?? 32);
  checkCount("inputTimeoutMs", options.inputTimeoutMs ?? 250);
}

/**
 * Drive from one external clock. The supplied game is owned by this simulation,
 * including its engine. Each connection must have one ordered input stream.
 */
export async function createSimulation<I, V>(
  contract: RoomContract<I, V>,
  options: SimulationOptions<I, V>,
): Promise<Simulation<I, V>> {
  checkSimulationOptions(options);
  const fixed = contract.inputMode === "fixed";
  const { tickRate = 60, maxPending = 32, inputTimeoutMs = 250 } = options;
  const engine = new Engine({ fixedTimestep: 1 / tickRate });
  const scheduler = engine.context.resolve(SystemSchedulerKey);
  const boundary = engine.context.resolve(ErrorBoundaryKey);
  // A socket may disconnect and reconnect between ticks. Only latch membership
  // changes at the fixed boundary, and distinguish two seats for the same ID.
  const connected = new Map<string, Slot<I>>();
  const players = new Map<string, Slot<I>>();
  let elapsed = 0;
  let running = true;
  let destroyed = false;
  let game: (Component | Scene) & RoomHooks<I, V>;
  let scene: Scene;
  function retire(p: Slot<I>) {
    players.delete(p.id);
    boundary.wrapCallback(() => game.onPlayerLeave?.(p), {
      kind: "Network onPlayerLeave",
      scene: scene.name,
    });
  }
  try {
    await invoke(boundary, "configure", () => options.configure?.(engine));
    await engine.start();
    game = invoke(boundary, "create", () =>
      options.create({ players, engine }),
    );
    scene = game instanceof Scene ? game : new MatchScene(game);
    scheduler.add(
      new RoomInputSystem(() => {
        if (!engine.scenes.activeScenes.includes(scene)) return;
        for (const [id, p] of players) {
          if (connected.get(id) !== p) retire(p);
        }
        for (const [id, p] of connected) {
          if (!players.has(id)) {
            players.set(id, p);
            boundary.wrapCallback(() => game.onPlayerJoin?.(p), {
              kind: "Network onPlayerJoin",
              scene: scene.name,
            });
          }
          if (fixed) {
            const next = p.queue.shift();
            p.input = next?.input;
            if (next) p.consumed = next.seq;
          } else
            p.input =
              elapsed - p.receivedAt < inputTimeoutMs ? p.latest : undefined;
        }
      }),
    );
    await engine.scenes.push(scene);
  } catch (error) {
    engine.destroy();
    throw error;
  }

  function join(id: string): Seat<V> {
    if (!running) throw new Error("Cannot join a stopped simulation");
    if (!id || connected.has(id))
      throw new Error("Invalid or occupied player ID: " + id);
    const p: Slot<I> = {
      id,
      input: undefined,
      latest: undefined,
      receivedAt: 0,
      queue: [],
      consumed: 0,
    };
    connected.set(id, p);
    return {
      receive(packet) {
        if (connected.get(id) !== p || !running) return false;
        try {
          if (fixed) {
            const { seq, input } = packet as Step<unknown>;
            const last = p.consumed + p.queue.length;
            if (!Number.isSafeInteger(seq) || seq < 1) return false;
            if (seq <= last) return true;
            if (seq !== last + 1 || p.queue.length >= maxPending) return false;
            p.queue.push({
              seq,
              input: contract.input.parse(structuredClone(input)),
            });
          } else {
            p.latest = contract.input.parse(structuredClone(packet));
            p.receivedAt = elapsed;
          }
          return true;
        } catch {
          p.latest = undefined;
          return false;
        }
      },
      snapshot() {
        if (!running || connected.get(id) !== p || players.get(id) !== p)
          return;
        if (scheduler.currentPhase !== null)
          throw new Error("Take snapshots between simulation ticks");
        const view = invoke(boundary, "viewFor", () =>
          structuredClone(contract.view.parse(game.viewFor(id))),
        );
        return { tick: scheduler.fixedStepIndex, ack: p.consumed, view };
      },
      leave() {
        if (connected.get(id) === p) connected.delete(id);
      },
    };
  }
  return {
    engine,
    players,
    join,
    tick(ms) {
      if (!running) throw new Error("Cannot tick a stopped simulation");
      if (!Number.isFinite(ms) || ms < 0 || !Number.isFinite(elapsed + ms))
        throw new RangeError("Invalid elapsed milliseconds: " + ms);
      elapsed += ms;
      try {
        engine.loop.tick(ms);
      } catch (error) {
        running = false;
        throw error;
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      running = false;
      connected.clear();
      // An empty room can be disposed before the next fixed step. Drain
      // admitted seats while the scene is still usable, even if a hook fails.
      const errors: unknown[] = [];
      for (const player of players.values()) {
        try {
          retire(player);
        } catch (error) {
          errors.push(error);
        }
      }
      try {
        engine.destroy();
      } catch (error) {
        errors.push(error);
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length)
        throw new AggregateError(errors, "Failed to destroy simulation");
    },
  };
}
