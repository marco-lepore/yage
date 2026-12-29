import { Component, Entity, Scene } from "@yagejs/core";
import type { Authenticate } from "../../src/index.js";
import { createRoomServer, type Player } from "../../src/realtime/server.js";
import {
  type Drive,
  hz,
  type TrackView,
  Runner,
  track,
  padX,
} from "./shared.js";

export class Boost extends Component {
  owner: string | null = null;
  claim(runner: Runner) {
    if (this.owner !== null || runner.motor.state.x < padX) return;
    this.owner = runner.networkKey;
    const { x, vx } = runner.motor.state;
    runner.motor.restore({ x: Math.min(100, x + 5), vx });
  }
}
class Pad extends Entity {
  boost!: Boost;
  setup() {
    this.boost = this.add(new Boost());
  }
}

class ServerDriver extends Component {
  constructor(
    private runner: Runner,
    private player: Player<Drive>,
  ) {
    super();
  }
  fixedUpdate() {
    if (this.player.input) this.runner.motor.step(this.player.input);
  }
}
class ClaimPad extends Component {
  constructor(
    private runner: Runner,
    private pad: Pad,
  ) {
    super();
    this.updatePriority = 10; // after ServerDriver on this runner
  }
  fixedUpdate() {
    this.pad.boost.claim(this.runner);
  }
}

class RaceRoster extends Component {
  private readonly runners = new Map<string, Runner>();
  private spawnId = 0;

  constructor(private readonly pad: Pad) {
    super();
  }
  join(player: Player<Drive>) {
    const runner = this.scene.spawn(Runner, {
      key: "runner:" + ++this.spawnId,
    });
    runner.add(new ServerDriver(runner, player));
    runner.add(new ClaimPad(runner, this.pad));
    this.runners.set(player.id, runner);
  }
  leave(player: Player<Drive>) {
    const runner = this.runners.get(player.id);
    if (!runner) return;
    this.runners.delete(player.id);
    runner.setActive(false);
    runner.destroy();
  }
  viewFor(playerId: string): TrackView {
    const me = this.runners.get(playerId);
    if (!me) throw new Error("Unknown runner");
    return {
      self: { key: me.networkKey, motion: { ...me.motor.state } },
      others: [...this.runners.values()]
        .filter((r) => r !== me)
        .map((r) => ({ key: r.networkKey, x: r.motor.state.x })),
      padOwner: this.pad.boost.owner,
    };
  }
}

export class ServerTrack extends Scene {
  readonly name = "server-track";
  private roster!: RaceRoster;

  onEnter() {
    const pad = this.spawn(Pad, { key: "boost" });
    this.roster = this.spawn("Roster", { key: "roster" }).add(
      new RaceRoster(pad),
    );
  }
  onPlayerJoin(player: Player<Drive>) {
    this.roster.join(player);
  }
  onPlayerLeave(player: Player<Drive>) {
    this.roster.leave(player);
  }
  viewFor(playerId: string) {
    return this.roster.viewFor(playerId);
  }
}

export function trackServer(authenticate: Authenticate) {
  return createRoomServer(track, {
    authenticate,
    maxPlayers: 2,
    tickRate: hz,
    snapshotRate: 20,
    create: () => new ServerTrack(),
  });
}
