# TAF 1.2 plan and first live update APIs

This is a development preview. The feature is opt-in. Install the host integration during a normal maintenance window first. Updating an installed application on disk does not change code already running in memory.

## Delivery plan

| Milestone | Implementation and acceptance criteria |
| --- | --- |
| 1. Presentation data | Start with small validated JSON overrides for artwork, menus, theme colors and display copy. Stage a complete replacement, opt in per host and commit only at an identified boundary. Verify malformed input, atomic replacement, concurrent readers and recovery. |
| 2. Application lifetime | Introduce generation leases, abort and disposal, and hot replacement of trusted application functions for future entries. Verify typeahead, nested dialogs, disconnect and teardown. Then define optional versioned state export, validation and restoration for a *single* active application at its own checkpoint. |
| 3. Host adoption | Integrate a registry of versioned applications. Add operator preview, audit, rollback and a per-application decision to drain or resume. Test masked prompts, transfers and long-lived callers before enabling migration. |
| 4. Process replacement | A persistent connection owner and cooperating workers are host responsibilities. Rehearse handover, backpressure, reconnects and drain deadlines with each transport. |
| 5. Stateful services | Apply presentation assets separately from rules. Changes to simulation code or storage require an explicit compatibility check, durable checkpoint and single-writer handoff. |
| 6. Release qualification | Rehearse health checks, compatible database upgrades, failure injection, downgrade and restore. Keep incompatible changes behind a maintenance window. |

The first preview implements the resource API, Node file polling and application replacement on entry. A host still owns schema validation, authorization, source trust and the point at which a change becomes visible. There is no in-place transfer of an active JavaScript stack, network socket or database handle.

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
