import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Reads a hosted server's access key file, without surrounding whitespace. */
export async function readKeyFile(file: string): Promise<string> {
  return (await readFile(path.resolve(file), "utf8")).trim();
}

/**
 * Saves a screenshot downloaded from a remote server under the system temp
 * directory and returns its absolute path. `name` must be a validated ID.
 */
export async function saveScreenshotCopy(
  server: string,
  name: string,
  bytes: ArrayBuffer,
): Promise<string> {
  const directory = path.join(
    os.tmpdir(),
    "yage-feedback",
    new URL(server).host.replace(/[^a-zA-Z0-9.-]/g, "_"),
  );
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${name}.png`);
  await writeFile(file, Buffer.from(bytes));
  return file;
}
