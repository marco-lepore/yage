export type FeedbackErrorCode = "invalid" | "conflict" | "stale" | "not-found";
export class FeedbackError extends Error {
  constructor(
    readonly code: FeedbackErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FeedbackError";
  }
}

/** A feedback server answered with an HTTP error status. */
export class FeedbackRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "FeedbackRequestError";
  }
  /** The server rejected or did not receive the access key. */
  get unauthorized(): boolean {
    return this.status === 401;
  }
}
