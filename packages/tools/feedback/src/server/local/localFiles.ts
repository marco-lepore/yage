import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Reads a hosted server's access key file, without surrounding whitespace. */
export async function readKeyFile(file: string): Promise<string> {
  return (await readFile(path.resolve(file), "utf8")).trim();
}

/**
 * Saves a screenshot downloaded from a remote server into a new private
 * temporary directory and returns its absolute path. The directory is
 * created fresh (mode 0700) and the file exclusively, so nothing another user
 * placed in the temp directory is followed or overwritten. `name` must be a
 * validated ID.
 */
export async function saveScreenshotCopy(
  name: string,
  bytes: ArrayBuffer,
): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "yage-feedback-"));
  const file = path.join(directory, `${name}.png`);
  await writeFile(file, Buffer.from(bytes), { flag: "wx", mode: 0o600 });
  return file;
}
