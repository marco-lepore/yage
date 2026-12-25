import { expect, test } from "@playwright/test";
import { expectBackend, gpuLaunchOptions } from "./graphics-backend.js";
import {
  openBaseline,
  read,
  readLighting,
  waitForSettled,
} from "./baseline-probe.js";

test.use({ launchOptions: gpuLaunchOptions });

test("the fixture draws every case on a WebGPU device", async ({ page }) => {
  await openBaseline(page, "?backend=webgpu");
  await waitForSettled(page);
  const reading = await read(page);
  const graphics = reading.readings["display"]!["graphics"] as Record<
    string,
    unknown
  >;
  await expectBackend(page, "webgpu", graphics["backend"]);

  expect(reading.errors.callbackErrors).toEqual([]);
  expect(graphics["maxSamples"]).toBe(4);
  expect(await readLighting(page)).toMatchObject([
    { scene: "baseline", fallback: null },
  ]);
});
