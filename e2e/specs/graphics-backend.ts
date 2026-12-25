import { expect, test, type Page } from "@playwright/test";

export const gpuLaunchOptions = {
  args: [
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    ...(process.platform === "linux" && process.env["CI"]
      ? [
          "--enable-unsafe-webgpu",
          "--use-webgpu-adapter=swiftshader",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          // Linux needs Vulkan-backed shared images for WebGPU canvases.
          "--enable-features=Vulkan",
          "--use-vulkan=swiftshader",
        ]
      : []),
  ],
};

/** A local WebGL fallback is a skip only if Chromium has no WebGPU adapter. */
export async function expectBackend(
  page: Page,
  requested: string,
  actual: unknown,
): Promise<void> {
  // RendererPlugin reports "webgl" while its capabilities include the version.
  const fellBack =
    actual === "webgl" || actual === "webgl1" || actual === "webgl2";
  if (!process.env["CI"] && requested === "webgpu" && fellBack) {
    const available = await page.evaluate(async () =>
      Boolean(await navigator.gpu?.requestAdapter()),
    );
    test.skip(!available, "Chromium started without a WebGPU adapter");
  }
  expect(actual).toBe(requested);
}
