import { parseArgs } from "node:util";
import path from "node:path";
import { readKeyFile, saveScreenshotCopy } from "../local/localFiles.js";
import { startFeedbackServer } from "../http/server.js";
import { FeedbackClient } from "../../client/FeedbackClient.js";
import { isAction, isStatus, parseTransition } from "../../shared/workflow.js";
import { validId } from "../../shared/protocol.js";
import type { FeedbackDetail } from "../../shared/protocol.js";
import { FeedbackRequestError } from "../../shared/errors.js";

/** Environment variable holding the access key for a hosted server. */
export const KEY_ENV = "YAGE_FEEDBACK_KEY";

const HELP = `yage-feedback serve [--dir .yage/feedback] [--port 5212] [--base-path /] [--project PATH] [--origin URL ...]
yage-feedback serve --hosted --public-url https://HOST [--host 127.0.0.1] [--key-file PATH] [--trust-proxy IP ...] [serve options]
yage-feedback list [--status open|ingested|addressed|resolved] [--server URL]
yage-feedback show ID [--server URL]
yage-feedback ingest|address|resolve|reopen ID --revision N --by ACTOR --request-id UUID [--note TEXT] [--server URL]

Read commands do not change status. Copy comment.revision from show.
Each transition needs a new request UUID. Retry an uncertain request with the
same UUID and unchanged arguments; the server applies it at most once.
Output is JSON; failures exit with code 1.

Hosted mode accepts remote clients that send an access key. The server reads
the key from ${KEY_ENV} or --key-file, never from an argument. Commands with an
HTTPS --server send ${KEY_ENV} as "Authorization: Bearer"; an HTTPS proxy that
injects that header itself works with any placeholder value or none. show
downloads a remote screenshot and reports the local path.`;

export async function runCli(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      dir: { type: "string" },
      project: { type: "string" },
      port: { type: "string" },
      "base-path": { type: "string" },
      server: { type: "string" },
      origin: { type: "string", multiple: true },
      hosted: { type: "boolean" },
      host: { type: "string" },
      "public-url": { type: "string" },
      "key-file": { type: "string" },
      "trust-proxy": { type: "string", multiple: true },
      help: { type: "boolean" },
      status: { type: "string" },
      revision: { type: "string" },
      by: { type: "string" },
      "request-id": { type: "string" },
      note: { type: "string" },
    },
  });
  const [command, id] = positionals;
  if (values.help || !command) {
    console.log(HELP);
    return;
  }
  const allowed =
    command === "serve"
      ? [
          "dir",
          "port",
          "origin",
          "base-path",
          "project",
          "hosted",
          "host",
          "public-url",
          "key-file",
          "trust-proxy",
        ]
      : command === "list"
        ? ["server", "status"]
        : command === "show"
          ? ["server"]
          : isAction(command)
            ? ["server", "revision", "by", "request-id", "note"]
            : [];
  for (const option of Object.keys(values))
    if (!allowed.includes(option))
      throw new Error(`--${option} is not supported by ${command}.`);
  if (command === "serve" && positionals.length === 1) {
    const port = Number(values.port ?? 5212);
    if (!Number.isInteger(port) || port < 0 || port > 65535)
      throw new Error(
        "--port must be an integer from 0 to 65535 (0 selects an available port).",
      );
    if (!values.hosted)
      for (const option of ["public-url", "key-file", "trust-proxy"] as const)
        if (values[option] !== undefined)
          throw new Error(`--${option} requires --hosted.`);
    const hosted = values.hosted
      ? {
          key: await readServerKey(values["key-file"]),
          publicUrl:
            values["public-url"] ??
            fail("--hosted requires --public-url https://HOST."),
          ...(values["trust-proxy"]
            ? { trustedProxies: values["trust-proxy"] }
            : {}),
        }
      : undefined;
    const directory = path.resolve(values.dir ?? ".yage/feedback");
    const server = await startFeedbackServer({
      directory,
      project: path.resolve(values.project ?? "."),
      port,
      ...(values.host ? { host: values.host } : {}),
      ...(hosted ? { hosted } : {}),
      ...(values["base-path"] ? { basePath: values["base-path"] } : {}),
      ...(values.origin ? { origins: values.origin } : {}),
    });
    const { host, port: bound } = server.listening;
    console.log(
      `YAGE feedback: ${server.url}\nData: ${directory}` +
        (hosted
          ? `\nListening: ${host.includes(":") ? `[${host}]` : host}:${bound} (HTTP; terminate TLS in front of it)` +
            (values.origin
              ? ""
              : "\nNo --origin: only the gallery can use this server.")
          : ""),
    );
    const shutdown = (): void => {
      void server.close().catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return;
  }
  const client = new FeedbackClient(values.server, {
    key: () => process.env[KEY_ENV],
  });
  let result: unknown;
  try {
    if (command === "list" && positionals.length === 1) {
      if (values.status !== undefined && !isStatus(values.status))
        throw new Error("Unknown feedback status.");
      result = await client.list(values.status);
    } else if (
      command === "show" &&
      id &&
      validId(id) &&
      positionals.length === 2
    )
      result = await localScreenshot(client, await client.show(id));
    else if (
      isAction(command) &&
      id &&
      validId(id) &&
      positionals.length === 2
    ) {
      if (!values.revision || !/^\d+$/.test(values.revision))
        throw new Error("--revision must be a nonnegative integer from show.");
      const request = parseTransition({
        requestId: values["request-id"] ?? null,
        expectedRevision: Number(values.revision),
        action: command,
        actor: values.by ?? null,
        ...(values.note !== undefined ? { note: values.note } : {}),
      });
      result = await client.transition(id, request);
    } else
      throw new Error(
        "Unknown command or arguments. Run yage-feedback --help.",
      );
  } catch (error) {
    if (error instanceof FeedbackRequestError && error.unauthorized)
      throw new Error(
        `${error.message} Set ${KEY_ENV}, or check the key your HTTPS proxy sends.`,
        { cause: error },
      );
    throw error;
  }
  console.log(JSON.stringify(result, null, 2));
}

function fail(message: string): never {
  throw new Error(message);
}

async function readServerKey(file: string | undefined): Promise<string> {
  const variable = process.env[KEY_ENV];
  if (file !== undefined && variable)
    throw new Error(`Set ${KEY_ENV} or --key-file, not both.`);
  const key = file !== undefined ? await readKeyFile(file) : variable?.trim();
  if (!key)
    throw new Error(
      `Hosted mode needs an access key: set ${KEY_ENV} or pass --key-file PATH. Generate one with \`openssl rand -base64 32\`.`,
    );
  return key;
}

/** A remote server's screenshot path names its own disk; download a local copy. */
async function localScreenshot(
  client: FeedbackClient,
  detail: FeedbackDetail,
): Promise<FeedbackDetail> {
  if (!client.remote) return detail;
  if (!validId(detail.capture.id))
    throw new Error("Feedback server returned an invalid capture ID.");
  const file = await saveScreenshotCopy(
    detail.capture.id,
    await client.screenshot(detail.screenshotUrl),
  );
  return { ...detail, screenshotPath: file };
}
