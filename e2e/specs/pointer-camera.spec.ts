import { expect, test, type Page } from "@playwright/test";
import { gotoFixture, stepFrames, waitForClock } from "./helpers.js";

interface Point {
  x: number;
  y: number;
}

interface PointerReading {
  screen: Point;
  world: Point;
  press: Point | null;
}

interface PointerCameraAPI {
  reading(): PointerReading;
  liveScreen(): Point;
  liveWorld(): Point;
  levelWorld(x: number, y: number): Point;
  minimapWorld(x: number, y: number): Point;
  pushPause(): Promise<void>;
  pushMinimap(): Promise<void>;
  pop(): Promise<void>;
}

type TestWindow = Window & { __pointerCameraTest__?: PointerCameraAPI };

/** The fixture's page API, called inside the page. */
function fixture(page: Page) {
  return {
    ready: () =>
      page.waitForFunction(
        () => (window as TestWindow).__pointerCameraTest__ !== undefined,
      ),
    reading: () =>
      page.evaluate(() =>
        (window as TestWindow).__pointerCameraTest__!.reading(),
      ),
    liveScreen: () =>
      page.evaluate(() =>
        (window as TestWindow).__pointerCameraTest__!.liveScreen(),
      ),
    liveWorld: () =>
      page.evaluate(() =>
        (window as TestWindow).__pointerCameraTest__!.liveWorld(),
      ),
    levelWorld: (x: number, y: number) =>
      page.evaluate(
        ([px, py]) =>
          (window as TestWindow).__pointerCameraTest__!.levelWorld(px, py),
        [x, y] as const,
      ),
    minimapWorld: (x: number, y: number) =>
      page.evaluate(
        ([px, py]) =>
          (window as TestWindow).__pointerCameraTest__!.minimapWorld(px, py),
        [x, y] as const,
      ),
    pushPause: () =>
      page.evaluate(() =>
        (window as TestWindow).__pointerCameraTest__!.pushPause(),
      ),
    pushMinimap: () =>
      page.evaluate(() =>
        (window as TestWindow).__pointerCameraTest__!.pushMinimap(),
      ),
    pop: () =>
      page.evaluate(() => (window as TestWindow).__pointerCameraTest__!.pop()),
  };
}

/** Move the real mouse to a canvas point and let one frame read it. */
async function moveTo(page: Page, x: number, y: number): Promise<void> {
  const box = await page.locator("canvas").boundingBox();
  if (!box) throw new Error("No canvas on the page.");
  await page.mouse.move(box.x + x, box.y + y);
  await stepFrames(page, 1);
}

function expectNear(actual: Point | null | undefined, expected: Point): void {
  expect(actual?.x).toBeCloseTo(expected.x);
  expect(actual?.y).toBeCloseTo(expected.y);
}

test.describe("Default pointer camera", () => {
  test("reads world coordinates through the scene's camera with no setCamera call", async ({
    page,
  }) => {
    await gotoFixture(page, "/pointer-camera.html");
    await waitForClock(page);
    const game = fixture(page);
    await game.ready();

    await moveTo(page, 40, 30);
    const reading = await game.reading();
    // The page scales the canvas, so the virtual position is near, not at,
    // the CSS position; the world position is checked against it.
    expect(reading.screen.x).toBeCloseTo(40, 0);
    expect(reading.screen.y).toBeCloseTo(30, 0);
    const expected = await game.levelWorld(reading.screen.x, reading.screen.y);
    expectNear(reading.world, expected);
    expect(reading.world).not.toEqual(reading.screen);

    await page.mouse.down();
    await stepFrames(page, 1);
    expectNear((await game.reading()).press, expected);
    await page.mouse.up();
    await stepFrames(page, 1);
  });

  test("keeps the level's camera under a pause menu and hands over to an overlay's own camera", async ({
    page,
  }) => {
    await gotoFixture(page, "/pointer-camera.html");
    await waitForClock(page);
    const game = fixture(page);
    await game.ready();

    // A pause menu without a camera: the paused level's camera still applies.
    await game.pushPause();
    await moveTo(page, 100, 60);
    const screen = await game.liveScreen();
    expectNear(
      await game.liveWorld(),
      await game.levelWorld(screen.x, screen.y),
    );
    await game.pop();

    // An overlay that leaves the level running and has its own camera.
    await game.pushMinimap();
    await moveTo(page, 100, 60);
    const overMinimap = await game.reading();
    expectNear(
      overMinimap.world,
      await game.minimapWorld(overMinimap.screen.x, overMinimap.screen.y),
    );

    // Popped: back to the level's camera, with no clearCamera call.
    await game.pop();
    await moveTo(page, 100, 60);
    const back = await game.reading();
    expectNear(back.world, await game.levelWorld(back.screen.x, back.screen.y));
  });
});
