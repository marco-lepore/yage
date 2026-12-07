import { createServer } from "node:http";
import { createFeedbackApplication } from "./application.js";
import type { FeedbackApplicationOptions } from "./application.js";
import { normalizeBasePath } from "../../shared/endpoint.js";
import { resolveHostedAccess } from "./access.js";

export interface FeedbackServerOptions extends FeedbackApplicationOptions {
  /** Zero lets the OS allocate an available port. */
  port?: number;
  /**
   * Bind address. Defaults to `127.0.0.1`. Any other than a loopback address
   * requires `hosted`.
   */
  host?: string;
}
export interface FeedbackServer {
  /** API URL; in hosted mode, on the public origin. */
  readonly url: string;
  /** Address and port the HTTP server listens on. */
  readonly listening: { readonly host: string; readonly port: number };
  /** Stops HTTP and waits for accepted writes before releasing the directory. */
  close(): Promise<void>;
}
export async function startFeedbackServer(
  options: FeedbackServerOptions,
): Promise<FeedbackServer> {
  const port = options.port ?? 5212;
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error("Feedback port must be an integer from 0 to 65535.");
  const host = options.host ?? "127.0.0.1";
  if (!options.hosted && !["127.0.0.1", "::1", "localhost"].includes(host))
    throw new Error(
      `Feedback server: binding ${host} accepts remote clients and requires hosted mode with an access key.`,
    );
  // Validates the key and public URL before the directory is locked.
  const publicOrigin = options.hosted
    ? resolveHostedAccess(options.hosted).origin
    : undefined;
  const app = createFeedbackApplication({
    ...options,
    // Vite's default dev origins, so a game on `vite` needs no --origin.
    // A hosted server allows only its own origin unless --origin is given.
    origins:
      options.origins ??
      (options.hosted
        ? []
        : ["http://localhost:5173", "http://127.0.0.1:5173"]),
  });
  const server = createServer(app.handle);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.off("error", reject);
        resolve();
      });
    });
  } catch (error) {
    await app.close();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Feedback server has no TCP address.");
  let closing: Promise<void> | undefined;
  const path = normalizeBasePath(options.basePath ?? "/").replace(/\/$/, "");
  return {
    url: `${publicOrigin ?? `http://${host === "::1" ? "[::1]" : host}:${address.port}`}${path}`,
    listening: { host: address.address, port: address.port },
    close: () => {
      closing ??= (async () => {
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
        await app.close();
      })();
      return closing;
    },
  };
}
