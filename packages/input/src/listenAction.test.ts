import {
  Component,
  Engine,
  ErrorBoundaryKey,
  Scene,
  SceneManagerKey,
} from "@yagejs/core";
import { describe, expect, it } from "vitest";
import { InputPlugin } from "./InputPlugin.js";
import { InputManagerKey } from "./types.js";

class Jumper extends Component {
  jumps = 0;

  onAdd() {
    this.listenAction("jump", () => this.jumps++);
  }
}

class Level extends Scene {
  readonly name = "level";
}

class PauseMenu extends Scene {
  readonly name = "pause";
}

class Hud extends Scene {
  readonly name = "hud";
  override readonly pauseBelow = false;
}

async function start() {
  const engine = new Engine();
  engine.use(new InputPlugin({ actions: { jump: ["Space"] } }));
  await engine.start();
  const input = engine.context.resolve(InputManagerKey);
  const press = (): void => {
    input._enqueueKeyDown("Space");
    engine.loop.tick(16);
    input._enqueueKeyUp("Space");
    engine.loop.tick(16);
  };
  return { engine, input, press };
}

describe("Component.listenAction with InputPlugin", () => {
  it("stops while a pause menu pauses its scene, and resumes after", async () => {
    const { engine, press } = await start();
    const level = new Level();
    await engine.scenes.push(level);
    const jumper = level.spawn("player").add(new Jumper());

    press();
    expect(jumper.jumps).toBe(1);

    await engine.scenes.push(new PauseMenu());
    press();
    expect(jumper.jumps).toBe(1);

    await engine.scenes.pop();
    press();
    expect(jumper.jumps).toBe(2);
    engine.destroy();
  });

  it("does not hand the press that closes a pause menu to the paused scene", async () => {
    const { engine, press } = await start();
    const level = new Level();
    await engine.scenes.push(level);
    const jumper = level.spawn("player").add(new Jumper());

    class CloseOnJump extends Component {
      onAdd() {
        this.listenAction("jump", () => {
          void this.use(SceneManagerKey).pop();
        });
      }
    }
    const menu = new PauseMenu();
    await engine.scenes.push(menu);
    menu.spawn("menu").add(new CloseOnJump());

    press();
    await Promise.resolve();
    expect(engine.scenes.active).toBe(level);
    expect(jumper.jumps).toBe(0);

    press();
    expect(jumper.jumps).toBe(1);
    engine.destroy();
  });

  it("keeps listening under an overlay that leaves its scene running", async () => {
    const { engine, press } = await start();
    const level = new Level();
    await engine.scenes.push(level);
    const jumper = level.spawn("player").add(new Jumper());
    const hud = new Hud();
    await engine.scenes.push(hud);
    const hudJumper = hud.spawn("hud").add(new Jumper());

    press();
    expect([jumper.jumps, hudJumper.jumps]).toEqual([1, 1]);
    engine.destroy();
  });

  it("stops when the scene exits", async () => {
    const { engine, input, press } = await start();
    const level = new Level();
    await engine.scenes.push(level);
    const jumper = level.spawn("player").add(new Jumper());
    await engine.scenes.pop();

    press();
    expect(jumper.jumps).toBe(0);
    input.clearAll();
    engine.destroy();
  });

  it("attributes a throwing handler through the error boundary", async () => {
    const { engine, input } = await start();
    const level = new Level();
    await engine.scenes.push(level);
    class Thrower extends Component {
      onAdd() {
        this.listenAction("jump", () => {
          throw new Error("boom");
        });
      }
    }
    level.spawn("player").add(new Thrower());

    expect(() => input.fireAction("jump")).toThrow("boom");
    const boundary = engine.context.resolve(ErrorBoundaryKey);
    expect(boundary.getCallbackErrors()).toContainEqual(
      expect.objectContaining({ kind: "Action listener", event: "jump" }),
    );
    engine.destroy();
  });
});
