import { NetworkError } from "../index.js";

export function requestKey(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new NetworkError("invalid_request_id", 400);
  }
  return value;
}

// A stable encoding for receipt comparisons. Preserve array order and avoid
// dropping fields or turning non-finite numbers into null before a commit.
export function encode(value: unknown): string {
  return JSON.stringify(normalize(value));
}

// JSON.stringify calls toJSON before its replacer (e.g. Date → string).
// Validate the original values and create a fresh, key-ordered tree first.
function normalize(value: unknown): unknown {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  if (Array.isArray(value)) return Array.from(value, normalize);
  if (
    typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  ) {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, normalize(record[key])]),
    );
  }
  throw new TypeError("Expected finite JSON data");
}
