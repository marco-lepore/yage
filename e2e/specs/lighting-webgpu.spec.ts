import { expect, test } from "@playwright/test";
import { expectBackend, gpuLaunchOptions } from "./graphics-backend.js";
import {
  BORDER_PROBES,
  CONE_PROBES,
  INSIDE_WALL,
  expectPictureMatchesQuery,
  levelsAlong,
  open,
  readBackend,
  setIntensities,
} from "./lighting-soft-probe.js";

test.use({ launchOptions: gpuLaunchOptions });

test.describe("Soft lighting on WebGPU", () => {
  test("draws the shadow border the query reports", async ({ page }) => {
    await open(page, "?backend=webgpu&renderer=shader&size=24");
    await expectBackend(page, "webgpu", await readBackend(page));
    await setIntensities(page, 1, 0);

    const levels = await levelsAlong(page, BORDER_PROBES);

    expect(Math.min(...levels.queried)).toBeLessThan(0.1);
    expect(Math.max(...levels.queried)).toBeGreaterThan(0.4);
    expectPictureMatchesQuery(levels);
  });

  test("fades a spotlight over the share of its spread it is given", async ({
    page,
  }) => {
    await open(page, "?backend=webgpu&renderer=shader&softness=0.6");
    await expectBackend(page, "webgpu", await readBackend(page));
    await setIntensities(page, 0, 1);

    const levels = await levelsAlong(page, CONE_PROBES);

    expect(Math.max(...levels.queried)).toBeGreaterThan(0.5);
    expectPictureMatchesQuery(levels);
  });

  test("draws a pixel inside a wall dark when the lamp reaches into it", async ({
    page,
  }) => {
    await open(page, "?backend=webgpu&renderer=shader&size=24&lampX=232");
    await expectBackend(page, "webgpu", await readBackend(page));
    await setIntensities(page, 1, 0);

    const levels = await levelsAlong(page, INSIDE_WALL);

    expect(levels.queried).toEqual([0, 0, 0, 0, 0]);
    expectPictureMatchesQuery(levels);
  });
});
