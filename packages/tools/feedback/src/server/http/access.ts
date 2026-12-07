import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

/** Shortest accepted access key. `openssl rand -base64 32` prints 44 characters. */
export const MIN_KEY_LENGTH = 32;

/** Hosted mode: the server accepts remote clients that send the access key. */
export interface FeedbackHostedServerOptions {
  /**
   * Access key every API request sends as `Authorization: Bearer <key>`.
   * At least 32 printable ASCII characters, without spaces.
   */
  key: string;
  /**
   * Public HTTPS origin of this server, as the TLS proxy serves it, for
   * example `https://feedback.example.com`. The proxy forwards paths unchanged.
   */
  publicUrl: string;
}

export interface HostedAccess {
  /** Public origin, such as `https://feedback.example.com`. */
  readonly origin: string;
  /** True when Host, or X-Forwarded-Host from a proxy that rewrites Host, names the public host. */
  acceptsHost(request: IncomingMessage): boolean;
  /** Timing-safe comparison of an `Authorization: Bearer` header with the key. */
  authorized(header: string | undefined): boolean;
}

const digest = (value: string): Buffer =>
  createHash("sha256").update(value).digest();

/** Validates hosted options at the entry and returns the request checks. */
export function resolveHostedAccess(
  options: FeedbackHostedServerOptions,
): HostedAccess {
  const key: unknown = options.key;
  if (typeof key !== "string" || !/^[\x21-\x7e]+$/.test(key))
    throw new Error(
      "Feedback hosted mode: the access key must contain only printable ASCII characters without spaces.",
    );
  if (key.length < MIN_KEY_LENGTH)
    throw new Error(
      `Feedback hosted mode: the access key must be at least ${MIN_KEY_LENGTH} characters, got ${key.length}. Generate one with \`openssl rand -base64 32\`.`,
    );
  let url: URL;
  try {
    url = new URL(options.publicUrl);
  } catch {
    throw new Error(
      `Feedback hosted mode: publicUrl must be an absolute HTTPS URL, got ${JSON.stringify(options.publicUrl)}.`,
    );
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new Error(
      `Feedback hosted mode: publicUrl must be an HTTPS origin without path, credentials, query, or fragment, got ${JSON.stringify(options.publicUrl)}.`,
    );
  const expected = digest(key);
  const host = url.host;
  const sameHost = (value: string | string[] | undefined): boolean => {
    const first = (Array.isArray(value) ? value[0] : value)
      ?.split(",")[0]
      ?.trim();
    if (!first) return false;
    try {
      // Normalizes case and drops an explicit :443.
      return new URL(`https://${first}`).host === host;
    } catch {
      return false;
    }
  };
  return {
    origin: url.origin,
    acceptsHost: (request) =>
      sameHost(request.headers.host) ||
      sameHost(request.headers["x-forwarded-host"]),
    authorized: (header) => {
      const match = header ? /^Bearer +(\S+) *$/i.exec(header) : null;
      // Hash both sides so the comparison has equal length and constant time.
      return !!match?.[1] && timingSafeEqual(digest(match[1]), expected);
    },
  };
}

const PRIVATE_ADDRESS =
  /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|^(?:::1$|f[cd][0-9a-f]{2}:)/i;

/**
 * The address that rate limits count against. A request from a loopback or
 * private address is assumed to come through the TLS proxy, so the last
 * `X-Forwarded-For` entry (the one that proxy appended) names the client.
 */
export function clientAddress(request: IncomingMessage): string {
  const socket = request.socket.remoteAddress ?? "unknown";
  const forwarded = request.headers["x-forwarded-for"];
  const list = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  const last = list?.split(",").at(-1)?.trim();
  return PRIVATE_ADDRESS.test(socket) && last ? last : socket;
}

/** Counts rejected keys per client in fixed windows; accepted requests are never counted. */
export class FailureLimiter {
  private readonly clients = new Map<
    string,
    { count: number; reset: number }
  >();
  constructor(
    private readonly limit = 20,
    private readonly windowMs = 10 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}
  /** Seconds until the client may try again, or 0. */
  retryAfter(client: string): number {
    const entry = this.clients.get(client);
    if (!entry) return 0;
    const now = this.now();
    if (entry.reset <= now) {
      this.clients.delete(client);
      return 0;
    }
    return entry.count >= this.limit
      ? Math.ceil((entry.reset - now) / 1000)
      : 0;
  }
  fail(client: string): void {
    const now = this.now();
    const entry = this.clients.get(client);
    if (entry && entry.reset > now) entry.count++;
    else this.clients.set(client, { count: 1, reset: now + this.windowMs });
    if (this.clients.size > 10_000)
      for (const [address, value] of this.clients)
        if (value.reset <= now) this.clients.delete(address);
  }
}
