import { Component, Entity, Scene, Transform } from "@yagejs/core";
import {
  createPrediction,
  joinRoom,
  type FixedConnection,
} from "../../src/realtime/client.js";
import {
  type Drive,
  hz,
  type TrackView,
  Runner,
  track,
  padX,
} from "./shared.js";

export type Link = FixedConnection<Drive, TrackView>;
export function connectTrack(endpoint: string, token: string) {
  return joinRoom(track, { endpoint, token });
}

export class LocalDriver extends Component {
  readonly prediction;
  constructor(
    link: Link,
    runner: Runner,
    private read: () => Drive,
  ) {
    super();
    const motor = runner.motor;
    this.prediction = createPrediction(link, {
      restore: (view) => motor.restore(view.self.motion),
      step: (input) => motor.step(input),
    });
  }
  fixedUpdate() {
    this.prediction.advance(this.read());
  }
}

class LocalPose extends Component {
  constructor(
    private runner: Runner,
    private pose: Transform,
  ) {
    super();
  }
  update() {
    this.pose.setPosition(this.runner.motor.state.x, 0);
  }
}

// Buffer remote positions by server tick. Render between two known points,
// never extrapolate past the newest received position.
export class RemotePose extends Component {
  private samples: { tick: number; x: number }[] = [];
  private cursor: number | undefined;
  constructor(private pose: Transform) {
    super();
  }
  push(tick: number, x: number) {
    if (tick <= (this.samples.at(-1)?.tick ?? -1)) return;
    this.samples.push({ tick, x });
    if (this.samples.length > 8) this.samples.shift();
    this.cursor = Math.max(this.cursor ?? -Infinity, tick - 6);
  }
  update(dt: number) {
    const points = this.samples;
    const latest = points.at(-1);
    if (!latest || this.cursor === undefined) return;
    this.cursor = Math.min(latest.tick, this.cursor + dt * hz);
    while (points[1] && points[1].tick <= this.cursor) points.shift();
    const [a, b] = points;
    if (!a) return;
    const t = b ? Math.max(0, (this.cursor - a.tick) / (b.tick - a.tick)) : 0;
    this.pose.setPosition(b ? a.x + t * (b.x - a.x) : a.x, 1);
  }
}

class Ghost extends Entity {
  pose!: RemotePose;
  setup() {
    this.pose = this.add(new RemotePose(this.add(new Transform())));
  }
}
class Roster extends Component {
  private ghosts = new Map<string, Ghost>();
  private tick = -1;
  constructor(
    private readonly pad: Entity,
    private readonly link: Link,
  ) {
    super();
  }
  update() {
    if (this.link.status === "closed") return;
    const { tick, view } = this.link.frame;
    if (tick <= this.tick) return;
    this.tick = tick;
    this.pad.setActive(view.padOwner === null);
    const present = new Set(view.others.map((p) => p.key));
    for (const [key, ghost] of this.ghosts) {
      if (present.has(key)) continue;
      this.ghosts.delete(key);
      ghost.setActive(false);
      ghost.destroy();
    }
    for (const { key, x } of view.others) {
      const ghost = this.ghosts.get(key) ?? this.scene.spawn(Ghost, { key });
      this.ghosts.set(key, ghost);
      ghost.pose.push(tick, x);
    }
  }
}

export class ClientTrack extends Scene {
  readonly name = "client-track";
  local!: Runner;
  driver!: LocalDriver;
  pad!: Entity;
  constructor(
    private link: Link,
    private read: () => Drive,
  ) {
    super();
  }
  onEnter() {
    this.pad = this.spawn("Boost", { key: "boost" });
    this.pad.add(new Transform()).setPosition(padX, 0);
    this.local = this.spawn(Runner, { key: this.link.frame.view.self.key });
    this.driver = this.local.add(
      new LocalDriver(this.link, this.local, this.read),
    );
    this.local.add(new LocalPose(this.local, this.local.add(new Transform())));
    this.spawn("Roster", { key: "roster" }).add(
      new Roster(this.pad, this.link),
    );
  }
  onExit() {
    void this.link.leave().catch(console.error);
  }
}
