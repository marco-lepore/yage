import type {
  FeedbackComment,
  FeedbackDetail,
  FeedbackStatus,
  FeedbackTransition,
  FeedbackUpload,
} from "../shared/protocol.js";
import { FeedbackRequestError } from "../shared/errors.js";

export interface FeedbackClientOptions {
  /** Defaults to 30000 ms. */
  timeoutMs?: number;
  /**
   * Access key for a hosted server, read before each request and sent as
   * `Authorization: Bearer <key>`. Omitted or empty sends no header.
   */
  key?: () => string | undefined;
}

/** Shared transport for the browser and CLI. Reading never acknowledges feedback. */
export class FeedbackClient {
  private readonly base: URL;
  private readonly timeoutMs: number;
  private readonly key: (() => string | undefined) | undefined;
  constructor(
    server = "http://127.0.0.1:5212",
    options: FeedbackClientOptions = {},
  ) {
    const timeoutMs = options.timeoutMs ?? 30_000;
    this.timeoutMs = timeoutMs;
    this.key = options.key;
    if (
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs <= 0 ||
      timeoutMs > 300_000
    )
      throw new Error(
        "Feedback request timeout must be an integer from 1 to 300000 ms.",
      );
    this.base = new URL(server);
    this.base.pathname = this.base.pathname.replace(/\/?$/, "/");
    const loopback =
      this.base.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname);
    if (
      !(loopback || this.base.protocol === "https:") ||
      this.base.username ||
      this.base.password ||
      this.base.search ||
      this.base.hash
    )
      throw new Error(
        "Feedback server must be a loopback HTTP URL or an HTTPS URL, without credentials, query, or fragment.",
      );
  }
  /** True for an HTTPS server; its screenshot paths name files on another machine. */
  get remote(): boolean {
    return this.base.protocol === "https:";
  }
  get server(): string {
    return this.base.href;
  }
  private async fetch(
    url: URL,
    body: unknown,
    signal: AbortSignal | undefined,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const headers: Record<string, string> = {};
    const key = this.key?.();
    if (key) headers["Authorization"] = `Bearer ${key}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
      ...(body !== undefined
        ? { method: "POST", body: JSON.stringify(body) }
        : {}),
      ...(Object.keys(headers).length ? { headers } : {}),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.status === 401)
      throw new FeedbackRequestError(
        401,
        "Feedback server rejected the access key (401). Check the key and try again.",
      );
    if (!response.ok)
      throw new FeedbackRequestError(
        response.status,
        `Feedback server returned ${response.status}: ${await response.text()}`,
      );
    return response;
  }
  private async request<T>(
    route: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await this.fetch(
      new URL(route.replace(/^\//, ""), this.base),
      body,
      signal,
    );
    return (await response.json()) as T;
  }
  /** PNG bytes for a detail's `screenshotUrl`, sent with the access key. */
  async screenshot(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
    const target = new URL(url, this.base);
    if (target.origin !== this.base.origin)
      throw new Error("Screenshot URL must be on the feedback server.");
    return (await this.fetch(target, undefined, signal)).arrayBuffer();
  }
  get galleryUrl(): string {
    return new URL("gallery/", this.base).href;
  }
  session(): Promise<{
    directory: string;
    project: string;
    galleryPath: string;
  }> {
    return this.request("session");
  }
  list(status?: FeedbackStatus): Promise<FeedbackComment[]> {
    return this.request(`/comments${status ? `?status=${status}` : ""}`);
  }
  show(id: string): Promise<FeedbackDetail> {
    return this.request(`/comments/${encodeURIComponent(id)}`);
  }
  save(upload: FeedbackUpload, signal?: AbortSignal): Promise<FeedbackDetail> {
    return this.request("/comments", upload, signal);
  }
  transition(id: string, request: FeedbackTransition): Promise<FeedbackDetail> {
    return this.request(
      `/comments/${encodeURIComponent(id)}/transitions`,
      request,
    );
  }
}
