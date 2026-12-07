import { Engine } from "@yagejs/core";
import { RendererPlugin } from "@yagejs/renderer";
import { DebugPlugin } from "@yagejs/debug";
import { InputPlugin } from "@yagejs/input";
import { FeedbackPlugin } from "../src/index.js";
import { FormationScene } from "./formation.js";

const params = new URLSearchParams(location.search);
const debug = params.get("debug") !== "false";
// ?hosted=https://feedback.example.com/ saves to a hosted server with a key.
const hosted = params.get("hosted");
const engine = new Engine({ debug });
const container = document.querySelector<HTMLElement>("#game")!;
engine.use(
  new RendererPlugin({
    width: 800,
    height: 450,
    backgroundColor: 0x172b38,
    container,
  }),
);
engine.use(new InputPlugin({ actions: { signal: ["Space"] } }));
engine.use(new DebugPlugin());
const feedback = new FeedbackPlugin({
  enabled: debug,
  ...(hosted ? { hosted: true, server: hosted } : {}),
  shortcuts:
    new URLSearchParams(location.search).get("shortcuts") === "custom"
      ? {
          feedback: { code: "KeyK", shift: true },
          freeze: { code: "KeyP", shift: true },
          stepFrame: { code: "Period" },
          stepTenFrames: { code: "Period", shift: true },
        }
      : true,
  context: () => ({
    host: "runtime",
    example: "formation",
    source: "demo/formation.ts",
  }),
});
engine.use(feedback);
await engine.start();
await engine.scenes.push(new FormationScene());
// A game menu entry: opens comment mode, asking for the key first if needed.
const menu = document.querySelector<HTMLButtonElement>("#menu-feedback")!;
menu.hidden = !hosted;
menu.onclick = () => feedback.open();
document.querySelector<HTMLButtonElement>("#destroy")!.onclick = () => {
  engine.destroy();
};
