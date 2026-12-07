import { afterEach, expect, it } from "vitest";
import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { saveScreenshotCopy } from "./localFiles.js";

const files: string[] = [];
afterEach(async () => {
  await Promise.all(
    files
      .splice(0)
      .map((file) => rm(path.dirname(file), { recursive: true, force: true })),
  );
});

it("writes each copy into a new private directory", async () => {
  const id = "a71b5152-dca6-4f7e-aeb4-3c4d3079d99e";
  const first = await saveScreenshotCopy(id, new Uint8Array([1, 2]).buffer);
  const second = await saveScreenshotCopy(id, new Uint8Array([3]).buffer);
  files.push(first, second);
  expect(path.dirname(first)).not.toBe(path.dirname(second));
  expect(path.basename(first)).toBe(`${id}.png`);
  expect([...(await readFile(second))]).toEqual([3]);
  if (process.platform !== "win32")
    expect((await stat(path.dirname(first))).mode & 0o777).toBe(0o700);
});
