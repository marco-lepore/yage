import { Room, Server, type Client } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import type { Authenticate, RoomContract } from "../index.js";
import { checkCount } from "./checked.js";
import {
  checkSimulationOptions,
  createSimulation,
  type Simulation,
  type Seat,
  type SimulationOptions,
} from "./simulation.js";
export type {
  Player,
  RoomContext,
  RoomHooks,
  SimulationOptions,
} from "./simulation.js";

export interface RoomOptions<I, V> extends SimulationOptions<I, V> {
  authenticate: Authenticate;
  maxPlayers: number;
  /** Report server failures privately. Matchmaking errors are sanitized. */
  onError?: (error: unknown) => void;
  /** Full per-player views per second. Defaults to min(20, tickRate). */
  snapshotRate?: number;
  /** Disconnect slow WebSocket readers above this backlog. Defaults to 1 MiB. */
  maxBufferedBytes?: number;
}

/** Register the returned room on an existing Colyseus server with server.define(). */
export function createRoomType<I, V>(
  contract: RoomContract<I, V>,
  options: RoomOptions<I, V>,
): new () => Room {
  checkSimulationOptions(options);
  const {
    maxPlayers,
    tickRate = 60,
    snapshotRate = Math.min(20, tickRate),
    maxBufferedBytes = 1048576,
  } = options;
  checkCount("maxPlayers", maxPlayers);
  checkCount("snapshotRate", snapshotRate);
  checkCount("maxBufferedBytes", maxBufferedBytes);
  if (snapshotRate > tickRate)
    throw new RangeError("snapshotRate cannot exceed tickRate");

  // This guard is per room type in this process. Cross-process exclusivity
  // needs a lease in the game's session service.
  const active = new Set<string>();
  type Peer = Client<{ auth: string; userData: Seat<V> }>;
  return class GameRoom extends Room<{ client: Peer }> {
    maxClients = maxPlayers;
    maxMessagesPerSecond = Math.max(90, Math.ceil(tickRate * 1.5));
    private host!: Simulation<I, V>;
    static async onAuth(token: string) {
      try {
        const id = token && (await options.authenticate(token));
        return id && !active.has(id) ? id : false;
      } catch (error) {
        // Colyseus forwards matchmaking exceptions to the caller.
        options.onError?.(error);
        return false;
      }
    }
    async onCreate() {
      try {
        this.host = await createSimulation(contract, options);
      } catch (error) {
        options.onError?.(error);
        throw new Error("Cannot initialize room", { cause: error });
      }
      this.onMessage("input", (client, data: unknown) => {
        if (
          client.userData &&
          !client.userData.receive(data) &&
          contract.inputMode === "fixed"
        ) {
          client.leave(4000, "Invalid input stream");
        }
      });
      let elapsed = 0;
      this.setTimestep((ms) => {
        try {
          this.host.tick(ms);
          elapsed += ms;
          if (elapsed < 1000 / snapshotRate) return;
          elapsed %= 1000 / snapshotRate;
          for (const client of this.clients) {
            const socket = client.ref;
            if (
              "bufferedAmount" in socket &&
              typeof socket.bufferedAmount === "number" &&
              socket.bufferedAmount > maxBufferedBytes
            ) {
              client.leave(4001, "Slow reader");
              continue;
            }
            const frame = client.userData?.snapshot();
            if (frame) client.send("view", frame);
          }
        } catch (error) {
          this.setTimestep();
          this.host.engine.logger.error(
            "network",
            "Stopping room after a simulation failure",
            error,
          );
          void this.disconnect(4002);
          options.onError?.(error);
        }
      }, 1000 / tickRate);
      // Install the timestep first so Colyseus doesn't start a second clock
      // while disabling its schema patches.
      this.patchRate = null;
    }
    onJoin(client: Peer) {
      const id = client.auth;
      if (!id || active.has(id)) throw new Error("Seat unavailable");
      client.userData = this.host.join(id);
      active.add(id);
    }
    onLeave(client: Peer) {
      if (!client.userData) return;
      client.userData.leave();
      if (client.auth) active.delete(client.auth);
    }
    onDispose() {
      this.host?.destroy();
    }
  };
}

/** A single room type on a standalone Node WebSocket server. */
export function createRoomServer<I, V>(
  contract: RoomContract<I, V>,
  options: RoomOptions<I, V>,
) {
  const GameRoom = createRoomType(contract, options);
  const transport = new WebSocketTransport({ maxPayload: 4096 });
  const server = new Server({
    transport,
    gracefullyShutdown: false,
    greet: false,
  });
  server.define(contract.name, GameRoom);
  return {
    async listen(port: number, hostname = "127.0.0.1") {
      await server.listen(port, hostname);
      const address = transport.server?.address();
      if (!address || typeof address === "string")
        throw new Error("No TCP address");
      const host =
        address.family === "IPv6"
          ? "[" + address.address + "]"
          : address.address;
      return "ws://" + host + ":" + address.port;
    },
    async close() {
      await server.gracefullyShutdown(false);
    },
  };
}
