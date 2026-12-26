# Publisher trust and runtime authorization

A repository can describe an app. A publisher can sign that description. Only an operator can approve installation. The host decides which trusted function can run and which operations it may perform for an authenticated caller.

Use `@lowtolerance/taf/security` on the host. No package, snapshot, signature or audit entry selects an executable module. The [signed registry](#review-and-apply) and [authorized catalog](#launch-an-approved-application) are opt-in. Existing direct package commands and ordinary catalogs remain available to trusted operators. If this policy is mandatory, restrict those entry points and filesystem access to the trusted writer.

## Threat model

| Input or failure | Enforcement | Host responsibility |
| --- | --- | --- |
| Copied, altered, stale or wrongly attributed metadata | An exact snapshot pin, detached Ed25519 signature, expiration, source ID and exclusive namespace rules for every advertised release | Establish key ownership independently, protect the clock, distribute fresh pins and withdraw superseded ones |
| Package substitution, grant changes or withdrawn dependencies | Check actual archive bytes and manifests, immutable pins, the full dependency graph, policy and reviewed store state | Review the actual code, license, data migration and host bindings |
| Stale approvals or partial writes | Persist operator intent before applying and require a matching commit receipt for launch | Protect the log, serialize administration, keep independent checkpoints and reconcile failures |
| Caller impersonation, confused service authority or stale handles | Explicit principal, per-operation decisions, scoped records, abort signals and bounded named operations | Authenticate the caller and operator, validate each destination and input, secure provider implementations |
| Resource exhaustion | Admission caps, storage and message quotas, limited pending work and deadlines, optional supervised workers | Size and monitor budgets, segregate expensive work, enforce operating-system limits |

**Only run trusted application code.** In-process code has the Node process's privileges. An app can use ambient Node APIs independently of the broker, allocate arbitrary memory or block the event loop. A signature does not establish code safety. Worker threads, JavaScript contexts and the existing child supervisor do not confine hostile code. This release does not enable execution of untrusted packages. That requires a separately reviewed OS identity, restricted filesystem, network and process permissions, hard CPU and memory budgets, brokered credentials, termination and recovery tests on each target OS.

## Rehearse with a disposable publisher

Start with a trusted [Set List build](registry.md#try-set-list) in a fresh generated project. Run `npm run package`, then create the local snapshot if it does not exist yet.

```sh
npm run --silent registry -- build club.json taf-example.set-list-0.1.0.tgz --id club.apps --publisher example.club --visibility private
```

Save this ES module as `rehearse.mjs` in the disposable project. It intentionally simulates two roles on one machine, creates an ephemeral key in memory, and refuses to replace files. Run `node rehearse.mjs` once. No private key is stored.

```js
import {generateKeyPairSync} from 'node:crypto'
import {mkdirSync, writeFileSync} from 'node:fs'
import {signSnapshot, verifySnapshot} from '@lowtolerance/taf/security'

const {privateKey, publicKey} = generateKeyPairSync('ed25519')
const proof = signSnapshot('club.json', privateKey, {expiresAt: Date.now() + 3_600_000})
const trust = {schema: 1, publishers: [{
  id: 'example.club', namespaces: ['example'], sources: ['club.apps'],
  keys: [publicKey.export({type: 'spki', format: 'pem'})]
}]}
mkdirSync('operator', {mode: 0o700})
for (const [path, value] of [['club.json.sig.json', proof], ['operator/trust.json', trust]]) {
  writeFileSync(path, JSON.stringify(value), {flag: 'wx', mode: 0o600})
}
console.log(verifySnapshot('club.json', proof, trust))
console.log('Snapshot SHA-256', proof.sha256)
```

For actual distribution, keep the signing key in the publisher's protected environment. Supply an Ed25519 private KeyObject to `signSnapshot`. Distribute the snapshot, its sibling `.sig.json` file and the archives. The receiving operator maintains a separate trust file, expected snapshot digest and audit log in directories that publishers, callers and applications cannot modify. Never import a trust file from the repository being evaluated. No CLI option takes a private key.

### Trust policy

- Schema 1 allows 1–64 publishers. Each has a unique dotted `id`, 1–32 source IDs, 1–32 exclusive namespaces and 1–8 Ed25519 SPKI PEM public keys. A key or source cannot be shared between rules. A namespace owns exactly its name and descendants at a dot boundary. For example `office` covers `office.grid` and excludes `officeplus.grid`. Overlapping assignments are rejected. An out-of-scope app invalidates the entire pinned snapshot.
- The detached signature covers the UTF-8 JSON array `["taf-publisher-v1",source,publisher,sha256,keyId,expiresAt]`. File SHA-256 includes all bytes of the snapshot. The key ID is lowercase SHA-256 of SPKI DER. Expiry is exclusive, in Unix epoch milliseconds. The signature is base64. The trust file limit is 512 KiB and the signature file limit is 4 KiB. Unknown fields, duplicate keys, linked files, invalid UTF-8 and malformed records fail verification.
- Supply `--trust FILE` to verify all pinned sources on each operation. Without a pin a source is browse-only. Without a trust policy the legacy pin-only workflow remains available and produces no signed admission receipt. A newer signed snapshot does not invalidate an older unexpired one automatically. Maintain the expected pins outside the repository.
- To rotate a key, verify a new public key independently, add it under the same owner, sign the replacement snapshot and review the new binding. Put withdrawn key IDs in the policy's top-level `revoked` list, up to 1,024. Use the registry's `--revoke ARCHIVE_SHA256` separately for denied artifacts. Changing a publisher's authority over an existing namespace requires operator review of historical data and caller access. No data ownership transfer is automated.

## Review and apply

Use `SNAPSHOT_HEX` from the rehearsal or an independently authenticated source. The CLI's operator ID is an audit label supplied by the trusted host. Authenticate it outside TAF.

```sh
npm run --silent registry -- list --source club.json --pin club.apps=SNAPSHOT_HEX --target 1.4.0 --trust operator/trust.json
npm run --silent registry -- plan example.set-list@0.1.0 --from club.apps --source club.json --pin club.apps=SNAPSHOT_HEX --target 1.4.0 --trust operator/trust.json --actor sysop --store operator/store --audit operator/decisions.jsonl
```

Check the publisher, key ID, expiry, version, files, permissions and dependency pins. A signed plan appends an audit event and leaves the store unchanged. Resolve and approve dependencies first. Only after independent approval use the reviewed ID and the same flags.

```sh
npm run --silent registry -- apply example.set-list@0.1.0 --from club.apps --source club.json --pin club.apps=SNAPSHOT_HEX --target 1.4.0 --trust operator/trust.json --actor sysop --store operator/store --audit operator/decisions.jsonl --approve REVIEW_ID
npm run --silent registry -- audit operator/decisions.jsonl --json
```

The ID binds the store review, source, pinned snapshots, normalized trust policy, expiry, signing key, artifact revocations, actor and resolved audit path. It conveys no authority by itself. Re-run the plan after any change. Prepare a fresh signed decision when moving a store, rotating a signing key, changing grants or switching source. An installed dependency without a matching signed receipt appears in the resolution order for reapproval. Use signed review of an older advertised version for a rollback, with new grant and migration decisions. Direct package changes cannot issue signed receipts.

## Launch an approved application

This function belongs in trusted host code. The host supplies a map of reviewed installed functions, separately verified against the expected ID, version, symbolic entry and archive SHA-256. Never import a path named by a package. A running host usually owns a single instance and serves many authenticated callers.

```js
import {createSecurityHost} from '@lowtolerance/taf/security'

export function startHost(snapshotPin, bindings, authorize, adapter, readBulletin) {
  return createSecurityHost({
    registry: {
      sources: ['club.json'], pins: {'club.apps': snapshotPin}, target: '1.4.0',
      trust: 'operator/trust.json', store: 'operator/store', audit: 'operator/decisions.jsonl'
    },
    activity: 'operator/activity.jsonl',
    bindings, authorize,
    limits: {maxActive: 256, maxPerApp: 64, maxPerCaller: 2},
    resources: {
      adapter,
      limits: {storageBytes: 16384, maxBytes: 4096, maxPending: 2},
      operations: [{
        service: 'bulletins', operation: 'latest',
        handle(scope, input) {
          if (input !== null) throw Error('Unexpected input')
          return readBulletin(scope.tenant, scope.user, scope.signal)
        }
      }]
    }
  })
}

export async function openSetList(host, ui, authenticatedCaller) {
  const catalog = host.catalog({...authenticatedCaller, signal: ui.signal})
  await catalog.launch('example.set-list', ui.push)
}
```

A named operation is available only when the manifest declares its service, the operator grants it, a handler exists and the host permits it. Set List requests no services. A different authorized application could call `await ui.services.bulletins.call('latest', null)`. Keep secrets and routing decisions inside the trusted handler. Use fixed or allowlisted destinations, recheck authorization at the side effect, enforce transport timeouts and validate returned data. Never expose raw sockets, a general URL fetcher, arbitrary paths, database handles, environment variables or tokens. The host decides which tenant and document each operation can address.

- `authorize(decision)` is synchronous. Return literal `true` for an allowed `launch`, a specific `grant` or a named `service` operation. A thrown error, missing answer or promise denies the action. The decision includes the tenant, user, app ID, version, publisher and digest. Grant and service checks include the service name. Service checks also include the operation. Recheck dynamic policy at every call, immediately before storage commits and before releasing replies.
- Use one `host.catalog({tenant,user,signal})` per caller. Tenant and user are opaque host IDs, at most 64 characters. The catalog reuses the existing caller authorization and terminal stack. `discover()` lists available applications, `describe(id)` reads verified metadata, and `launch(id, push)` checks the bindings and all dependencies again. Always await the entire child. A child may invoke another app only through an authorized host operation.
- Changing policy in memory affects subsequent authorization calls. For immediate withdrawal, deny future launches in host policy and call `host.revoke({tenant,user,app})` to cancel matching invocations, including dependents. Omit the app for a caller-wide withdrawal. Invoke `host.refresh()` after store or file-policy changes. The host also refreshes active callers periodically. File changes can take up to a polling interval plus scheduling delay to be observed. Verification failure during refresh withdraws active access. Recreate the host to change source paths, pinned digests or the archive deny list.
- Cancellation aborts pending terminal reads, resource operations and child views. A cooperative child returns to its parent. An already-started side effect cannot be undone by cancellation. Host operations must honor the signal. A revoked invocation holds its slot until its callback settles. On shutdown call `host.close()`, wait for launches to finish and close owned adapters and supervised processes.

### Invoke another application

Enable [application intents](intents.md#bind-two-signed-applications) on this host and approve the `intents` service for both apps. Access the port with `intentsFor(ui)` inside the actual bound function. This special grant is bound to the view, separate from ordinary named handlers. The child gets its own grants. A shared document ticket carries no storage adapter. An active intent also consumes service calls and a child invocation slot. Audit records can include `peer`, `intent` and `intentVersion`.

## Resource budgets

| Scope | Default | Enforcement |
| --- | --- | --- |
| Invocations | 256 total, 64 per app, 4 per tenant and user | Reject before handing out services |
| Duration and policy refresh | 900,000 ms and 5,000 ms | Earliest signature expiry or deadline ends the invocation. Host refresh checks idle callers. |
| Preferences and data | 16,384 bytes each | One revisioned JSON record per tenant, app, caller and kind, including metadata. Default storage is in memory. Use a trusted settings adapter for persistence. |
| Named operation | 16,384 bytes per request or reply, 5,000 ms | Bounded detached JSON. Disallow accessors, proxies and arbitrary live handles. Ignore late replies. |
| Service use | 1,024 attempts per invocation, 8 outstanding per invocation, 256 outstanding per host | Retain outstanding capacity until the provider settles, even after timeout. |
| Trusted child process | Existing deadlines and queue limits, no heap override by default | Configure `createProcessHost` with optional `maxOldSpaceMiB` from 32 to 4096. It applies to each supervised V8 old generation, including recovery. |

A supervised worker can handle CPU-intensive requests outside the terminal loop. The existing process deadline terminates blocked work and supervises recovery. It is a wall-time limit. V8 old-space settings exclude native allocations and other process memory. In-process timers and cooperative cancellation cannot preempt synchronous code. No total RAM or OS CPU quota is asserted.

## Audit and recovery

Use `openPermissionAudit(path).read()` to inspect frozen records, or `taf registry audit FILE --json` to verify the chain and return counts and its head. Events use sequence numbers, host time, previous hash and record hash. The writer accepts only bounded decision fields. Keep caller IDs pseudonymous. Payloads, exception messages, file paths and secrets do not belong in audit records. Service events describe authorization decisions, not proof of completion at an external service.

1. A signed review records an allowed or denied decision. Apply verifies the current decision and its recorded review. A durable `apply/allowed` event precedes the store write. The store revalidates under its writer lock. A later `apply/committed` event supplies the admission receipt.
2. The log and store are separate files. A missing commit, including after a write failure, suspends admission for that app. On `TAF_AUDIT_COMMIT` the store changed and CLI JSON reports `applied: true`. Stop affected launches, inspect the installed version and grants, verify the log and independently retained checkpoint, repair the storage problem, then issue a new signed review and approval of the verified release. Never synthesize missing audit entries.
3. Preserve checkpoints independently. Compare the retained sequence and digest against `entries[seq - 1]?.hash`. A hash chain alone cannot detect an attacker replacing the entire file or removing a suffix across restarts. Protect audit files and locks against other writers. Investigate a stale lock with writers stopped. Never truncate a live log.
4. Logs are bounded. The default is 4 MiB. A full or damaged log rejects additional records. Optional `activity` separates runtime events from durable admissions. Drain a host and retain its final checkpoint before switching to a fresh activity log. Preserve the decisions file. Moving to a new approval log requires reapproval of installed releases. Keep disk and retention headroom and monitor both logs. Recording uses synchronous file checks and fsync. Measure the cost on the actual deployment filesystem before rollout.

Run `npm run check:package` for an installed TypeScript rehearsal. Run `npm run bench:security` for 200 simulated callers, independent storage, abort and retained-handle checks with ephemeral keys. These commands do not establish hostile-code isolation or release qualification.
