# TAF 1.2 plan and first live update APIs

This is a development preview. The feature is opt-in. Install the host integration during a normal maintenance window first. Updating an installed application on disk does not change code already running in memory.

For a complete host that uses every API on this page, run `npm run lookout -- --demo` and read [Lookout](lookout.md).

## Delivery plan

| Milestone | Implementation and acceptance criteria |
| --- | --- |
| 1. Presentation data | Start with small validated JSON overrides for artwork, menus, theme colors and display copy. Stage a complete replacement, opt in per host and commit only at an identified boundary. Verify malformed input, atomic replacement, concurrent readers and recovery. |
| 2. Application lifetime | Introduce generation leases, abort and disposal, and hot replacement of trusted application functions for future entries. Verify typeahead, nested dialogs, disconnect and teardown. Then define optional versioned state export, validation and restoration for a *single* active application at its own checkpoint. |
| 3. Host adoption | Integrate a registry of versioned applications. Add operator preview, audit, rollback and a per-application decision to drain or resume. Test masked prompts, transfers and long-lived callers before enabling migration. |
| 4. Process replacement | A persistent connection owner and cooperating workers are host responsibilities. Rehearse handover, backpressure, reconnects and drain deadlines with each transport. |
| 5. Stateful services | Apply presentation assets separately from rules. Changes to simulation code or storage require an explicit compatibility check, durable checkpoint and single-writer handoff. |
| 6. Release qualification | Rehearse health checks, compatible database upgrades, failure injection, downgrade and restore. Keep incompatible changes behind a maintenance window. |

Alpha 2 completes the first two milestones and starts host adoption with a named registry and per-caller checkpoints. Alpha 3 adds operator review and one-step rollback. Alpha 4 introduces cooperating application processes with a stable session owner. A host still owns schema validation, authorization, source trust and the point at which a change becomes visible. There is no in-place transfer of an active JavaScript stack, network socket or database handle.

## Change presentation data

```js
import { createLiveResource, watchJsonFile } from '@lowtolerance/taf/runtime';

const heading = createLiveResource({title:'Welcome'}, {
  prepare(raw) {
    if (typeof raw?.title !== 'string' || !/^[ -~]{1,40}$/.test(raw.title))
      throw Error('Expected a printable heading');
    return Object.freeze({title:raw.title});
  },
});
const stop = watchJsonFile('./display.json', heading, {
  onError() { console.warn('Display update rejected'); },
});

function enterMenu() {
  heading.commit();
  return heading.current; // retain this snapshot for the entire menu
}

function shutdown() {
  stop();
  heading.close();
}
```

Use a trusted private directory. Write a complete JSON document to a sibling file, then rename it over the target. Polling starts immediately and repeats after each read (default 1000 ms). The timer does not keep Node alive. The default byte limit is 65536, configurable up to 4 MiB. The reader rejects non-regular files, invalid UTF-8 and malformed JSON. A missing file leaves the last version in use. Restore a known good document to roll back. Avoid secrets, executable code, terminal escape sequences and raw error logging. File access belongs to the host.

`stage(raw)` runs a synchronous prepare function. It must return an independent snapshot and validate every accepted field. A rejected stage leaves the active and last valid pending versions intact. Multiple successful stages replace the pending version. `commit()` publishes the pending value and increments `version` (initially 1), or returns false if nothing is waiting. The optional synchronous `onStage` callback can request a redraw. Keep parsing and validation cheap because they execute on the host event loop. Stop the watcher before closing the resource.

## Change a trusted application

```js
import { createLiveApp, runApp } from '@lowtolerance/taf/runtime';

const menu = createLiveApp(firstMenu);
const enter = session => runApp(session, menu.app);

function activate(replacement) {
  menu.stage(replacement);
  return menu.commit();
}
```

A new entry through `runApp` or `ui.push` uses the published function. Existing callers stay on their original version until return, error or disconnect. Their input queue, child dialogs and service grants remain with their session. A host may supply `prepare(source, signal)` to construct the function. Stage only trusted functions already loaded by the host. JSON polling never imports application code.

Use the per-call `ui.signal` for caller-specific work. Use the prepare signal for shared generation resources. When an old version loses its last user, its signal aborts and optional `dispose(value)` runs once. `close()` blocks new acquisitions, drops pending work and lets existing users drain. A rejected preparation aborts its own signal. Cleanup failures are sent to `onError` and do not roll back a committed version. Disposal promises run in the background.

For other asynchronous uses, call `const lease = resource.acquire()`, read `lease.value` and call `lease.release()` in a finally block. A raw `current` reference does not defer disposal. Applications must cooperate with cancellation and release their own external resources.

## Migrate an active caller at a checkpoint

Use one registry per host. Register each independent application once. The default policy is `drain`. Existing calls keep their version until they exit. Choose `resume` only when a handler has a safe, explicit boundary and a small state schema.

```js
import { createAppRegistry, runApp } from '@lowtolerance/taf/runtime';
const registry = createAppRegistry();
function counter(increment) {
  return {
    schema: 1,
    start: () => ({count:0}),
    save: state => ({count:state.count}),
    restore(data, from) {
      if (from !== 1) throw Error('Unknown schema');
      return {count:data.count};
    },
    validate: state => Number.isSafeInteger(state.count),
    async step(ui, state, signal) {
      const key = await ui.key(undefined, signal);
      if (key.name === 'escape') return {done:true, value:state.count};
      state.count += increment;
      return {checkpoint:true};
    },
  };
}
const app = registry.register('counter', counter(1), {policy:'resume'});
const enter = session => runApp(session, app.app);
function upgrade() {
  app.stage(counter(2));
  app.commit();
}
```

A step explicitly returns `{checkpoint:true}` after completing its work. Never do this inside a password prompt, editor, transaction or transfer. The runtime also checks that there is no suspended parent, read, transfer or queued key. It never consumes input to force an update. Under continuous input the caller may stay on the old version until the queue drains.

For host-owned loops, call `app.open(context, {signal, canMigrate})`, then `handle.checkpoint(currentContext)` before rendering. The predicate must explicitly return true. Read `handle.implementation` and `handle.state` again after the checkpoint. Close the handle in a finally block. The registry never persists a caller snapshot. A bounded copy of plain JSON data crosses the boundary, with 16 KiB by default, 4096 nodes and 32 levels. Pass only minimal UI state. Never export secrets, caller credentials, service grants, file descriptors or transports. Recheck access against the current host context.

Hooks are trusted and synchronous. Keep save pure, derive replacement state independently and attach temporary cleanup to the supplied signal. A failed export, restore or validation retires the candidate for that caller only. That caller can try again after another commit. Success aborts the old per-caller scope and releases its lease. Cleanup of the shared generation waits for remaining callers. To roll back, stage and commit the last good source again with compatible restoration or let incompatible users drain. A commit cannot undo side effects in application code.

Use `registry.inspect()` for active counts, versions and pending flags. The optional `onEvent` receives only the app name, event type and version numbers. Wire these to a host audit log as appropriate. `registry.close()` stops admissions and drains handles. Sessions and network ownership stay with the host throughout.

## Review and publish individual applications

For an operator-driven host, use `createUpdateManager` in place of a bare registry. Register trusted factories and small JSON sources. A source can select among locally installed implementations. Only the host can grant access to configuration files or update controls.

```js
import { createUpdateManager, readJsonFile } from '@lowtolerance/taf/runtime';

const updates = createUpdateManager({onEvent: event => audit(event)});
const scores = updates.register('scores', {layout:'wide'}, {
  policy:'resume',
  describe: raw => ['Layout ' + raw.layout],
  prepare(raw) {
    if (!['wide','compact'].includes(raw.layout)) throw TypeError('Unknown layout');
    return installedScoreView(raw.layout);
  },
});

async function preview() {
  const before = scores.inspect();
  const source = await readJsonFile('./scores.json', {maxBytes:2048});
  return scores.stage(source, before.revision);
}

function publish(review) {
  return scores.apply(review.revision);
}
```

Show the operator the current and pending descriptions, policy, caller count and version. Recheck authority after every wait and pass the exact revision they saw. A stale action throws. Replacing the file after staging cannot change the approved bytes. On a read failure a host can use `discard(before.revision)` to invalidate an older proposal. A failed stage invalidates it automatically. The description hook receives its own copy before preparation and must handle untrusted fields. Return 1–128 lines of at most 120 characters each, without control characters. Render as plain text.

Each registration returns its own `open` and `app` interfaces. A publish changes admissions immediately. Active calls resume only at eligible checkpoints or drain according to registration policy. `rollback(review.revision)` requires no pending update and re-prepares the previous source as a fresh version, consuming that rollback point on success. An unsuccessful rollback leaves the current application and rollback point intact. Review, approval and history are process-local. Persist approved configuration separately if it should survive restarts.

The default source limit is 64 KiB, configurable with `sourceBytes` up to 1 MiB, with the same structural limits as checkpoints. The manager emits only names, event types and version numbers. Host logs should identify the responsible operator separately. Close the manager on shutdown. Never give callers direct access to management methods.

## Replace an application process in Node (alpha 4)

A persistent host owns each transport, decoder, input queue, session, authorization check and write to storage. A supervised child runs a trusted part of the application, such as computing a view from public data. Give the worker a bounded request with a complete checkpoint. It has no affinity to a particular caller. The host renders its validated result. No caller reconnect or socket transfer is needed when that child changes.

Install a trusted module in a private, read-only application directory. For example, in `view-worker.js` write

```js
import { serveWorker } from '@lowtolerance/taf/runtime/process';
serveWorker(({prefix}) => {
  if (!['A','B'].includes(prefix)) throw Error('Unsupported view');
  return ({position}) => ({label:prefix + position});
});
```

Create one supervisor for the application in the host.

```js
import { createProcessHost } from '@lowtolerance/taf/runtime/process';
const workers = createProcessHost(new URL('./view-worker.js', import.meta.url), {
  probe: () => ({position:0}),
  validate: (result, input, source) => result?.label === source.prefix + input.position,
});
workers.commit(await workers.stage({prefix:'A'}));
const candidate = await workers.stage({prefix:'B'});
// Await operator review, recheck authority and verify the exact ticket.
if (candidate.ready) workers.commit(candidate);
else workers.discard(candidate);
const view = await workers.current.request({position:3});
await workers.close();
```

- A candidate is a fresh OS process with a protocol handshake and a validated probe. Keep the reviewed ticket, including its process ID and entry-file digest. Commit only that ticket at the application's safe point. The old child drains accepted requests while new requests go to the replacement. A handle from a previous release cannot submit new work. Bound overlap to three children per supervisor. Discard superseded proposals.
- For a code upgrade, the host can supply a second fixed file URL as `alternate` when constructing the supervisor. Keep both complete releases installed side by side. Use `stage(source, 'alternate')` to test the new one. The default release follows the active process. Replacing its entry file in place fails the digest check. Use `stagePrevious()` to prepare the previous source and its exact entry file again before rollback. Automatic recovery and rollback check that the trusted entry file still matches the original digest. Dependencies must also be held immutable by the host. The digest only checks consistency. Verify the source separately. Never accept executable paths, module text or commands from JSON, clients or update forms. A child runs with the host account’s permissions.
- Keep actions, credentials, raw keys and private prompts in the host. Process one request at a time per child with a bounded FIFO (64 outstanding by default). Request and response values are limited to 64 KiB each by default, with the checkpoint structural limits. The host does not resend a backpressured write or replay an ambiguous request. Use `request(input,{signal})` to release a disconnected caller's wait. Reject stale results after a resize, disconnect or application change. Prefer local rendering during typeahead.
- Startup and probe each have a 5 s deadline. Requests including queue time default to 500 ms, and retiring children have 1500 ms to drain before forced termination. Set `startMs`, `timeoutMs`, `drainMs`, `capacity` and `maxBytes` to fit the host. A bad reply, missed in-flight deadline or worker failure rejects outstanding work. A live generation gets one automatic restart with its original source and another probe. Retain a safe local view or return to a parent menu on failure. A failed candidate cannot evict the live generation.
- Use `onEvent` for lifecycle metadata, and await `close()` on shutdown. Restarting the persistent owner itself, handing over a database writer and resuming an arbitrary JavaScript call stack are outside this protocol.

## Stateful services in alpha 5

Use `createUpdateManager().registerService(name, initial, hooks)` for a trusted service that already owns a writer. It shares the manager's review list, revision checks, discard and one-step rollback controls. Keep the listener, caller queues, session identities and exclusive storage lock in the host. Stage small immutable descriptors of installed releases. Authenticate the operator before each action. Never interpret a descriptor as a command or an executable path.

The host supplies synchronous hooks. A release change runs in one turn with no admissions or application actions interleaved.

1. `describe(source)` returns plain review lines. `compatible(current,next)` must explicitly accept the initial pair, staging and each cutover, including rollback. Check the installed code, saved format and in-memory contract. Use `active()` for the optional caller count.
2. `canCommit()` must return true at a safe boundary. `checkpoint(current,next)` flushes and verifies a durable recovery point while the original writer is open. Return a receipt of 1–128 ASCII letters, digits, underscores or hyphens. Keep large state outside TAF.
3. `release(receipt)` closes the old writer and returns true. Keep the outer ownership lock. `acquire(next,receipt,false)` verifies and installs the replacement, returning true only when fully ready.
4. Return false from acquisition only when the attempt made no changes and left no writer. TAF attempts the previous release once with `recovering=true`. An ambiguous release, exception during acquisition or failed recovery sets `fenced`. Stop writes and require host recovery. TAF never retries an ambiguous operation.

Use the revision returned by `inspect()` for `stage(source,revision)`, `apply(revision)`, `discard(revision)` and `rollback(revision)`. Refresh after an error. Rollback takes a **new** checkpoint and switches code while preserving current data. Never restore an earlier image over intervening writes. The host handles durable release selection, restart, storage failures and lock cleanup. Bound the time spent inside these hooks to the transport budget. Incompatible schemas and long storage work need a maintenance window.

## Release qualification in alpha 6

A service can split writer acquisition from durable publication. Keep the existing release selection intact during acquisition. Use these optional synchronous hooks on both apply and rollback.

- `healthy(source,receipt,recovering)` runs with the acquired writer open and before the first new action. Check the real connection, data and a representative operation without writing or queuing any work. Return true to pass. A false result or synchronous exception triggers confirmed release of the candidate and one attempt to reopen and probe the previous writer. The review revision changes even on failure.
- `commit(source,receipt)` runs once after candidate acceptance. Atomically persist the release selection and any compatible additive changes, then return true. Recovery skips this hook. An unconfirmed commit, asynchronous probe, uncertain writer ownership or failed recovery fences the service. Stop serving it and check storage offline before restarting.

`inspect().health` reports the last handoff outcome in this process. It starts as `unchecked`, remains unchecked on successful updates without a probe, becomes `healthy` after a probed commit, or `recovered` after reopening the previous writer. A `fenced` result takes priority. This is a checkpoint result, not continuous monitoring.

Before enabling updates, test interruption on both sides of the durable transaction with disposable storage. Reopen with the committed selection, check that an older reader tolerates the new schema, and compare the latest data after a failed rollback and retry. Restore a verified backup to a separate directory and compare identifiers and balances. A backup only contains writes through its checkpoint. Require downtime for incompatible changes or uncertain recovery.
