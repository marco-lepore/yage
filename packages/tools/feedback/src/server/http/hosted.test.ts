import { afterEach, expect, it } from "vitest";
import { createServer, request as httpRequest } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PNG } from "pngjs";
import { startFeedbackServer } from "./server.js";
import type { FeedbackServer } from "./server.js";
import { FeedbackClient } from "../../client/FeedbackClient.js";
import { FeedbackRequestError } from "../../shared/errors.js";
import type { FeedbackUpload } from "../../shared/protocol.js";

const KEY = "hosted-test-key-0123456789abcdefghijkl";
const PUBLIC = "https://feedback.example.test";
const roots: string[] = [];
const servers: FeedbackServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});
async function directory(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "feedback-hosted-"));
  roots.push(root);
  return root;
}
async function hosted(origins?: string[]): Promise<FeedbackServer> {
  const server = await startFeedbackServer({
    directory: await directory(),
    port: 0,
    basePath: "/api/",
    hosted: { key: KEY, publicUrl: PUBLIC },
    ...(origins ? { origins } : {}),
  });
  servers.push(server);
  return server;
}
interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}
/** Plays the TLS proxy: plain HTTP to the bound port with the public Host. */
function call(
  server: FeedbackServer,
  route: string,
  headers: Record<string, string> = {},
  method = "GET",
  body?: string,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(
      {
        host: "127.0.0.1",
        port: server.listening.port,
        path: route,
        method,
        headers: { host: "feedback.example.test", ...headers },
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (text += chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: text,
          }),
        );
      },
    );
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}
const auth = { authorization: `Bearer ${KEY}` };
function upload(): FeedbackUpload {
  const captureId = randomUUID();
  const created = new Date().toISOString();
  const png = new PNG({ width: 1, height: 1 });
  png.data = Buffer.from([0, 128, 255, 255]);
  return {
    capture: {
      version: 1,
      id: captureId,
      sessionId: randomUUID(),
      created,
      frame: 2,
      url: "https://game.example.test/",
      width: 1,
      height: 1,
      context: {},
      snapshot: { frame: 2 },
      entities: [],
    },
    image: "data:image/png;base64," + PNG.sync.write(png).toString("base64"),
    comment: {
      id: randomUUID(),
      captureId,
      created,
      text: "Hosted comment",
      target: { kind: "global" },
      status: "open",
    },
  };
}

it("refuses remote binding without hosted mode and hosted mode without a valid key", async () => {
  await expect(
    startFeedbackServer({
      directory: await directory(),
      port: 0,
      host: "0.0.0.0",
    }),
  ).rejects.toThrow("requires hosted mode");
  const dir = await directory();
  await expect(
    startFeedbackServer({
      directory: dir,
      port: 0,
      hosted: { key: "", publicUrl: PUBLIC },
    }),
  ).rejects.toThrow("access key");
  // Validation runs before the lock, so the directory stays usable.
  servers.push(await startFeedbackServer({ directory: dir, port: 0 }));
});

it("checks the key on every API request and reports the public URL", async () => {
  const server = await hosted();
  expect(server.url).toBe(`${PUBLIC}/api`);
  expect((await call(server, "/api/comments")).status).toBe(401);
  const wrong = await call(server, "/api/health", {
    authorization: `Bearer ${KEY}x`,
  });
  expect(wrong.status).toBe(401);
  expect(wrong.headers["www-authenticate"]).toContain("Bearer");
  expect(wrong.body).not.toContain(KEY);
  expect((await call(server, "/api/comments", auth)).body).toBe("[]");

  const data = upload();
  const saved = await call(
    server,
    "/api/comments",
    { ...auth, "content-type": "application/json" },
    "POST",
    JSON.stringify(data),
  );
  expect(saved.status).toBe(200);
  const unauthorizedSave = await call(
    server,
    "/api/comments",
    { "content-type": "application/json" },
    "POST",
    JSON.stringify(upload()),
  );
  expect(unauthorizedSave.status).toBe(401);
  const image = `/api/captures/${data.capture.id}/screenshot.png`;
  expect((await call(server, image)).status).toBe(401);
  expect((await call(server, image, auth)).headers["content-type"]).toBe(
    "image/png",
  );
  const list = JSON.parse((await call(server, "/api/comments", auth)).body);
  expect(list).toHaveLength(1);
});

it("checks Host and Origin as seen through the proxy", async () => {
  const server = await hosted(["https://game.example.test"]);
  expect(
    (await call(server, "/api/health", { ...auth, host: "127.0.0.1" })).status,
  ).toBe(403);
  expect(
    (
      await call(server, "/api/health", {
        ...auth,
        host: "127.0.0.1",
        "x-forwarded-host": "feedback.example.test",
      })
    ).status,
  ).toBe(200);
  const preflight = await call(
    server,
    "/api/comments",
    {
      origin: "https://game.example.test",
      "access-control-request-headers": "authorization,content-type",
    },
    "OPTIONS",
  );
  expect(preflight.status).toBe(204);
  expect(preflight.headers["access-control-allow-headers"]).toContain(
    "Authorization",
  );
  expect(preflight.headers["access-control-allow-origin"]).toBe(
    "https://game.example.test",
  );
  expect(
    (
      await call(server, "/api/health", {
        ...auth,
        origin: "https://other.example.test",
      })
    ).status,
  ).toBe(403);
  // The gallery is same-origin with the public URL.
  expect(
    (await call(server, "/api/health", { ...auth, origin: PUBLIC })).status,
  ).toBe(200);
});

it("serves the static gallery shell without the key and marks it hosted", async () => {
  const server = await hosted();
  const page = await call(server, "/api/gallery/");
  expect(page.status).toBe(200);
  expect(page.body).toContain('name="feedback-hosted" content="true"');
  expect((await call(server, "/api/session")).status).toBe(401);
});

it("rate-limits rejected keys per client", async () => {
  const server = await hosted();
  for (let i = 0; i < 20; i++)
    expect(
      (
        await call(server, "/api/health", {
          authorization: "Bearer wrong",
          "x-forwarded-for": "203.0.113.7",
        })
      ).status,
    ).toBe(401);
  const blocked = await call(server, "/api/health", {
    ...auth,
    "x-forwarded-for": "203.0.113.7",
  });
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  expect(
    (
      await call(server, "/api/health", {
        ...auth,
        "x-forwarded-for": "203.0.113.8",
      })
    ).status,
  ).toBe(200);
});

it("sends the key as a bearer header and reports a rejected key", async () => {
  const seen: (string | undefined)[] = [];
  const echo = createServer((request, response) => {
    seen.push(request.headers.authorization);
    response.writeHead(seen.length === 1 ? 200 : 401, {
      "Content-Type": "application/json",
    });
    response.end("[]");
  });
  await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
  try {
    const address = echo.address();
    if (!address || typeof address === "string") throw new Error("No port");
    let key: string | undefined = "first-key";
    const client = new FeedbackClient(`http://127.0.0.1:${address.port}/`, {
      key: () => key,
    });
    expect(client.remote).toBe(false);
    await client.list();
    key = undefined;
    const error: unknown = await client.list().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FeedbackRequestError);
    expect((error as FeedbackRequestError).unauthorized).toBe(true);
    expect(seen).toEqual(["Bearer first-key", undefined]);
  } finally {
    await new Promise((resolve) => echo.close(resolve));
  }
  expect(new FeedbackClient("https://feedback.example.test/api/").remote).toBe(
    true,
  );
  expect(() => new FeedbackClient("http://feedback.example.test/")).toThrow(
    "loopback HTTP URL or an HTTPS URL",
  );
});
