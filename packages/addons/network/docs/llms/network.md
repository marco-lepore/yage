# @yagejs-addons/network

Install alongside `@yagejs/core`. Import only the adapters you use. The root
defines shared contracts. Use synchronous `Codec<T>.parse(unknown)` validators
for finite JSON values, reject unknown fields and keep values unchanged
across a parse and round trip. Version incompatible contracts by name.

## Durable operations

- `defineApi(name, {profile: query(output), leaders: query(input, output), pull: command(input, output)})` defines typed methods. Each command takes an input and `{requestId, signal?}`. Reuse an ID only for a retry of the same intent. IDs use 1–128 letters, digits, underscores or hyphens.
- `/http/client` exports `createHttpClient(api, {endpoint, token, fetch?})`. The token can be a string or an async provider. Queries accept a final optional `{signal}`. `createClient(api, send)` lets a custom transport receive `{api, operation, input, requestId, signal}` and return the decoded output.
- `/http/server` exports `createHttpServer(api, {authenticate, store, handlers, now?, basePath?, maxBodyBytes?, onError?, errorBoundary?})`. Mount the returned Fetch handler for `POST /<api>/<operation>` with a bearer token, JSON input (`null` for an argument-free query) and an `Idempotency-Key` for commands. Include any base path in the client's endpoint. Maximum input defaults to 64 KiB.
- `authenticate(token)` returns a stable player ID or `null`. Handlers receive `({db, playerId, now}, input)`. Time is server epoch milliseconds. Authorize in the handler. Throw `NetworkError(publicCode, status)` for a public rejection. Internal errors return 500. Use `createDispatcher(api, {store, handlers, now?, errorBoundary?})` behind your own authentication. Supply `{playerId, operation, input, requestId?}` from a trusted host.
- `createSyncDispatcher(api, {store, handlers, now?, errorBoundary?})` from `/http/server` takes the same verified request and returns the decoded value synchronously. Use `SyncStore<Tx>` and `SyncHandlers<typeof api.operations, Tx>` for synchronous SQLite transactions. Finish async body reads and authentication first. Returning a thenable throws immediately. If a returned promise rejects, the error boundary also records the cause. Never schedule work using a transaction handle after return.
- Supply an `@yagejs/core` `ErrorBoundary` as `errorBoundary` to either dispatcher or `createHttpServer`. Handler throws and async rejections, including projection failures, reach its logger and `getCallbackErrors()`. The default boundary is private with `LogLevel.None`. Direct dispatch propagates failures. HTTP `onError` receives internal errors before a generic 500 response.
- Ordinary commands replay their exact saved replies and skip the handler. Check any revocable access before dispatch. For a fresh authorized view on every attempt, keep the same shared command and use `projectedCommand({outcome, execute(ctx, input), project(ctx, outcome, input)})` in the server's handler table. Type the table with `Handlers<typeof api.operations, Tx>` or `SyncHandlers`. Only `execute` mutates. The outcome codec validates what is saved. The read-only projector checks current access and returns the public reply. Both callbacks share the transaction and timestamp. Projection failure rolls back the first execution and preserves an existing receipt on replay. Version incompatible outcome schemas.
- `createMemoryStore(initial)` clones state for each read and serializes writes. Receipts stay in memory until shutdown. For PostgreSQL install `postgres@3`, run `networkReceiptTable` from `/postgres` in a migration, pass `createPostgresStore(sql)` and do all work through the supplied transaction. Own the pool, migrations and receipt retention.
- Implement `Store<Tx>` for other databases. `read(run)` uses a read-only snapshot. `once(action, run)` serializes claims on `(api, playerId, requestId)`. Commit the returned JSON string, canonical payload and game writes together. Reuse the reply on retry, reject changed payloads with 409 and roll back throws. Protect different keys with game constraints or conditional writes. Keep side effects outside replay and use an outbox for external delivery.
- Both built-in stores support projections. A custom store needs `onceProjected(action, run, project)` for projected commands. Use the same key and payload checks as `once`. Save only the validated outcome string from `run(db)` on a miss. Return `project(db, saved)` inside the transaction on both hit and miss. Await callbacks before commit in async stores. The canonical payload includes the operation, validated input and receipt format. Protect sensitive input. Reusing an ID across receipt formats returns 409.

## Realtime

`defineRoom(name, {input, view, inputMode?})` declares a contract. Install
`@colyseus/core@0.18` and `@colyseus/ws-transport@0.18` for the Node 22+
server, `@colyseus/sdk@0.18` for the client. Secure HTTP and WebSocket traffic,
validate origins and enforce rate limits at the gateway.

- `/realtime/server` exports `createRoomServer(contract, {authenticate, maxPlayers, create, configure?, tickRate?, snapshotRate?, inputTimeoutMs?, maxPending?, maxBufferedBytes?, onError?})`. Call `await server.listen(port, hostname?)` (loopback by default) and `await server.close()`. To register multiple room types with one Colyseus server, use `server.define(contract.name, createRoomType(contract, options))`. The duplicate-player guard is per room type per process.
- `configure(engine)` runs before start. `create({engine, players})` returns a fresh Scene or Component with `viewFor(playerId)` and optional synchronous `onPlayerJoin(player)` and `onPlayerLeave(player)` hooks. Spawn keyed entities and attach gameplay components. Read `player.input` from `fixedUpdate`. Only project authorized data. The defaults are 60 steps and up to 20 full views per second.
- `/realtime/client` exports `joinRoom(contract, {endpoint, token, roomId?, firstViewTimeoutMs?, maxPending?})`. Wait for the first validated view, then read `link.view` or `link.frame` with `{tick, ack, view}`. Call `await link.leave()` on exit. When `link.status` is `"closed"`, join again and build fresh state.
- Default `"latest"` mode uses `link.sendInput(input)`. Refresh held inputs. A missing, invalid or expired input (250 ms by default) gives `undefined`. For `"fixed"` input use one writer per link, either `link.sendStep(input)` or the predictor. Each fixed step consumes at most one sequenced input. Duplicate inputs are ignored. A gap or a full server queue closes the fixed stream. Both sides default to 32 pending inputs.
- `createPrediction(link, {restore(view), step(input, pass), maxPending?, errorBoundary?})` restores a baseline immediately. Call `advance(input)` once per client fixed step at the same tick rate. A false return means nothing was predicted. `reconcile()` applies a newer snapshot without sending input. Replay deterministic local logic only. Distinguish `"predict"` from `"replay"` for effects. Use `pending` and `acknowledged` to monitor progress. Interpolate remote views separately.

## Custom host and transport

`/realtime` requires only core. Call `await createSimulation(contract, {create, configure?, tickRate?, maxPending?, inputTimeoutMs?})`,
then `simulation.join(verifiedId)` for each authenticated connection.
Use `simulation.tick(elapsedMs)` from one clock. After a fixed step,
`seat.snapshot()` supplies a complete per-player frame. Construct
`createRoomLink(contract, baseline, {send, leave, maxPending?})` with that
first frame. Deliver outbound packets to `seat.receive(packet)` in order
and further frames to `link.receive(frame)`. In fixed mode send `{seq, input}`
starting at 1. In latest mode send the raw input. Return false from `send`
when the transport cannot enqueue. Close a broken stream with `link.close()`,
call `seat.leave()` on disconnect and `simulation.destroy()` on shutdown.

Use a separate simulation per active zone. Supply authorization, interest
filtering, checkpointing, ownership leases and cross-zone handoffs in the
game service. A room is held in memory for its lifetime.
