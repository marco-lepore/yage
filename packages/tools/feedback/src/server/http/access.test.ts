import { describe, expect, it } from "vitest";
import type { IncomingMessage } from "node:http";
import {
  FailureLimiter,
  clientAddress,
  resolveHostedAccess,
} from "./access.js";

const KEY = "k".repeat(32);
const request = (
  headers: IncomingMessage["headers"],
  remoteAddress = "127.0.0.1",
): IncomingMessage =>
  ({ headers, socket: { remoteAddress } }) as unknown as IncomingMessage;

describe("resolveHostedAccess", () => {
  it("rejects short, empty, and whitespace keys at the entry", () => {
    expect(() =>
      resolveHostedAccess({ key: "short", publicUrl: "https://a.test" }),
    ).toThrow("at least 32 characters, got 5");
    expect(() =>
      resolveHostedAccess({ key: "", publicUrl: "https://a.test" }),
    ).toThrow("printable ASCII");
    expect(() =>
      resolveHostedAccess({
        key: `${KEY} with spaces`,
        publicUrl: "https://a.test",
      }),
    ).toThrow("printable ASCII");
  });
  it("requires an HTTPS origin as the public URL", () => {
    for (const publicUrl of [
      "http://a.test",
      "https://a.test/api/",
      "https://user:pass@a.test",
      "https://a.test/?q=1",
      "a.test",
    ])
      expect(() => resolveHostedAccess({ key: KEY, publicUrl })).toThrow(
        "publicUrl",
      );
    expect(
      resolveHostedAccess({ key: KEY, publicUrl: "https://A.test:443" }).origin,
    ).toBe("https://a.test");
  });
  it("accepts only the exact bearer key", () => {
    const access = resolveHostedAccess({
      key: KEY,
      publicUrl: "https://a.test",
    });
    expect(access.authorized(`Bearer ${KEY}`)).toBe(true);
    expect(access.authorized(`bearer ${KEY}`)).toBe(true);
    expect(access.authorized(undefined)).toBe(false);
    expect(access.authorized("Bearer ")).toBe(false);
    expect(access.authorized(`Bearer ${KEY}x`)).toBe(false);
    expect(access.authorized(`Bearer ${KEY.slice(1)}`)).toBe(false);
    expect(
      access.authorized(
        `Basic ${Buffer.from(`user:${KEY}`).toString("base64")}`,
      ),
    ).toBe(false);
    expect(access.authorized(KEY)).toBe(false);
  });
  it("matches Host or a proxy's X-Forwarded-Host against the public host", () => {
    const access = resolveHostedAccess({
      key: KEY,
      publicUrl: "https://feedback.a.test",
    });
    expect(access.acceptsHost(request({ host: "feedback.a.test" }))).toBe(true);
    expect(access.acceptsHost(request({ host: "Feedback.A.test:443" }))).toBe(
      true,
    );
    expect(
      access.acceptsHost(
        request({
          host: "127.0.0.1:5212",
          "x-forwarded-host": "feedback.a.test",
        }),
      ),
    ).toBe(true);
    expect(access.acceptsHost(request({ host: "evil.test" }))).toBe(false);
    expect(access.acceptsHost(request({ host: "feedback.a.test:8443" }))).toBe(
      false,
    );
    expect(access.acceptsHost(request({}))).toBe(false);
  });
});

describe("clientAddress", () => {
  const trusted = new Set(["127.0.0.1", "::1", "10.0.0.2"]);
  it("trusts the last X-Forwarded-For entry only from a trusted proxy", () => {
    expect(
      clientAddress(
        request({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }, "10.0.0.2"),
        trusted,
      ),
    ).toBe("203.0.113.9");
    expect(
      clientAddress(
        request({ "x-forwarded-for": "203.0.113.9" }, "::ffff:127.0.0.1"),
        trusted,
      ),
    ).toBe("203.0.113.9");
    // Another machine on the private network cannot claim a client's address.
    expect(
      clientAddress(
        request({ "x-forwarded-for": "203.0.113.9" }, "10.0.0.7"),
        trusted,
      ),
    ).toBe("10.0.0.7");
    expect(clientAddress(request({}, "::1"), trusted)).toBe("::1");
  });
  it("validates configured proxies and applies them", () => {
    expect(() =>
      resolveHostedAccess({
        key: KEY,
        publicUrl: "https://a.test",
        trustedProxies: ["proxy.local"],
      }),
    ).toThrow("trusted proxy must be an IP address");
    const access = resolveHostedAccess({
      key: KEY,
      publicUrl: "https://a.test",
      trustedProxies: ["10.0.0.2"],
    });
    expect(
      access.client(request({ "x-forwarded-for": "203.0.113.9" }, "10.0.0.2")),
    ).toBe("203.0.113.9");
    expect(
      access.client(request({ "x-forwarded-for": "203.0.113.9" }, "10.0.0.3")),
    ).toBe("10.0.0.3");
  });
});

describe("FailureLimiter", () => {
  it("blocks a client after the limit until its window ends", () => {
    let now = 0;
    const limiter = new FailureLimiter(3, 60_000, () => now);
    for (let i = 0; i < 3; i++) {
      expect(limiter.retryAfter("a")).toBe(0);
      limiter.fail("a");
    }
    expect(limiter.retryAfter("a")).toBe(60);
    expect(limiter.retryAfter("b")).toBe(0);
    now = 30_000;
    expect(limiter.retryAfter("a")).toBe(30);
    now = 60_000;
    expect(limiter.retryAfter("a")).toBe(0);
  });
});
