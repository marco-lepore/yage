# @yagejs-addons/network

Use authenticated queries and retryable commands for durable game state. Run
a YAGE Scene or Component in an authoritative room and predict local input
with the same movement code on both peers.

```sh
npm install @yagejs-addons/network @yagejs/core
```

| Import under `@yagejs-addons/network` | Use                                                           | Additional dependency                                   |
| ------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- |
| Root                                  | `defineApi`, `query`, `command`, `defineRoom`, `NetworkError` | None                                                    |
| `/http/client`                        | `createHttpClient` or `createClient` with your transport      | None                                                    |
| `/http/server`                        | Fetch handler, async and sync dispatchers, projected commands | None                                                    |
| `/postgres`                           | Transactional receipts and game writes                        | `postgres@3`                                            |
| `/realtime`                           | Simulation, ordered room link and prediction                  | None                                                    |
| `/realtime/client`                    | `joinRoom` and `createPrediction`                             | `@colyseus/sdk@0.18`                                    |
| `/realtime/server`                    | Node 22+ host or room type                                    | `@colyseus/core@0.18` and `@colyseus/ws-transport@0.18` |

See the [guide](https://yage.dev/addons/network/) for server and client code.
The [track example](https://github.com/marco-lepore/yage/tree/main/packages/addons/network/examples/track)
shares a motor between two YAGE scenes. Run its tests from the YAGE checkout
after building `@yagejs/core`.

```sh
npm test -w @yagejs-addons/network -- examples/track
```

The [SQLite example](https://github.com/marco-lepore/yage/tree/main/packages/addons/network/examples/sqlite)
uses `createSyncDispatcher` and `projectedCommand` to return the same rewards
with a current balance after a restart. Run it on Node 24 with
`npm test -w @yagejs-addons/network -- examples/sqlite`.

Run the full addon suite with `npm test -w @yagejs-addons/network`. Set
`YAGE_TEST_PGHOST` to opt into the PostgreSQL test on a disposable database.
The test uses the usual `PGDATABASE`, `PGUSER`, `PGPORT` and `PGPASSWORD`
settings and creates and drops its own schema.
