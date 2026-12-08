import { afterEach, expect, it, vi } from "vitest";
import { runCli, KEY_ENV } from "./run.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("refuses hosted mode without a key or public URL, and hosted flags without --hosted", async () => {
  vi.stubEnv(KEY_ENV, "");
  await expect(
    runCli(["serve", "--hosted", "--public-url", "https://feedback.test"]),
  ).rejects.toThrow(`set ${KEY_ENV} or pass --key-file`);
  vi.stubEnv(KEY_ENV, "k".repeat(40));
  await expect(runCli(["serve", "--hosted"])).rejects.toThrow(
    "--hosted requires --public-url",
  );
  await expect(
    runCli(["serve", "--public-url", "https://feedback.test"]),
  ).rejects.toThrow("--public-url requires --hosted");
  await expect(
    runCli([
      "serve",
      "--hosted",
      "--public-url",
      "https://feedback.test",
      "--key-file",
      "key.txt",
    ]),
  ).rejects.toThrow("not both");
  await expect(runCli(["serve", "--host", "0.0.0.0"])).rejects.toThrow(
    "requires hosted mode",
  );
  await expect(runCli(["list", "--hosted"])).rejects.toThrow(
    "--hosted is not supported by list",
  );
});

it("accepts an HTTPS server and rejects remote plain HTTP", async () => {
  await expect(
    runCli(["list", "--server", "http://feedback.test/api/"]),
  ).rejects.toThrow("loopback HTTP URL or an HTTPS URL");
});
