import { Client } from "@colyseus/sdk";
import type { FixedRoom, LatestRoom } from "../index.js";
import {
  createRoomLink,
  type FixedConnection,
  type Receiver,
  type RoomConnection,
} from "./link.js";
import { checkCount } from "./checked.js";
export {
  createPrediction,
  type Prediction,
  type PredictionModel,
} from "./prediction.js";
export type { FixedConnection, RoomConnection, Frame } from "./link.js";

export interface JoinOptions {
  endpoint: string;
  token: string;
  /** Omit to join an available room or create a new one. */
  roomId?: string;
  maxPending?: number;
  /** After matchmaking. Defaults to 10 seconds. */
  firstViewTimeoutMs?: number;
}
export interface Joined {
  readonly roomId: string;
}

export function joinRoom<I, V>(
  contract: FixedRoom<I, V>,
  opts: JoinOptions,
): Promise<FixedConnection<I, V> & Joined>;
export function joinRoom<I, V>(
  contract: LatestRoom<I, V>,
  opts: JoinOptions,
): Promise<RoomConnection<I, V> & Joined>;
export async function joinRoom<I, V>(
  contract: FixedRoom<I, V> | LatestRoom<I, V>,
  {
    endpoint,
    token,
    roomId,
    maxPending = 32,
    firstViewTimeoutMs = 10000,
  }: JoinOptions,
): Promise<(RoomConnection<I, V> | FixedConnection<I, V>) & Joined> {
  checkCount("maxPending", maxPending);
  checkCount("firstViewTimeoutMs", firstViewTimeoutMs);
  if (firstViewTimeoutMs > 2147483647)
    throw new RangeError("Invalid firstViewTimeoutMs");
  const sdk = new Client(endpoint, {
    headers: { Authorization: "Bearer " + token },
  });
  const room =
    roomId === undefined
      ? await sdk.joinOrCreate(contract.name)
      : await sdk.joinById(roomId);
  // A new connection needs a new baseline, input stream and predictor.
  room.reconnection.enabled = false;
  const transport = {
    maxPending,
    async leave() {
      await room.leave();
    },
    send(packet: unknown) {
      if (!room.connection.isOpen) return false;
      room.send("input", packet);
      return true;
    },
  };
  const timeout = AbortSignal.timeout(firstViewTimeoutMs);
  return new Promise((resolve, reject) => {
    let link:
      | ((FixedConnection<I, V> | RoomConnection<I, V>) & Receiver)
      | undefined;
    function fail(error: unknown) {
      timeout.removeEventListener("abort", expired);
      link?.close();
      reject(error);
      void room.leave(false);
    }
    function expired() {
      fail(new Error("Timed out waiting for initial view"));
    }
    if (room.name !== contract.name) {
      fail(new Error("Room contract mismatch"));
      return;
    }
    timeout.addEventListener("abort", expired, { once: true });
    room.onLeave(() => {
      timeout.removeEventListener("abort", expired);
      if (link) link.close();
      else reject(new Error("Left before initial view"));
    });
    room.onMessage("view", (data: unknown) => {
      try {
        if (link) {
          link.receive(data);
          return;
        }
        link = createRoomLink(contract, data, transport);
        timeout.removeEventListener("abort", expired);
        resolve(Object.assign(link, { roomId: room.roomId }));
      } catch (error) {
        fail(error);
      }
    });
  });
}
