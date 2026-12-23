# Host services and application trust

**Proposed for review in W1.** Names and examples are sketches. The [roadmap](../../docs/roadmap.md) sets the scope. The [candidate runtime declarations](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/runtime/index.d.ts) and [live update guide](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/docs/live.md) are design references pending certification.

## ADR-04 — Give each app invocation its own service lifetime

**Proposal.** Keep `runApp` and `AppView<S>.services`. The host binds grants to the session, app, invocation and generation. A nested app gets only explicitly delegated services. Existing apps need no wrapper. Use `createAppRegistry` for generations and `createUpdateManager` for reviewed changes. A service cannot publish its own replacement.

Drain by default. Opt into resume only at an explicit checkpoint with no pending read, queued input, nested dialog, sensitive prompt, transfer or transaction. Save bounded UI state with an independent schema version. Revalidate access and prepare replacement state before cutover. Exclude credentials, grants and handles. A failed restore cancels candidate work and leaves that caller on its old lease.

On exit or successful migration, revoke the retiring invocation's grants, abort its work, then run idempotent cleanup. Reject stale completions even if a backend ignored cancellation. Dispose shared resources after the last lease releases. Draining can keep two generations resident.

**Test.** Open two callers, migrate one and disconnect it during cleanup. Its old handle must reject writes. The other caller must retain service until exit. Count one final shared disposal, including when a cleanup hook throws.

## ADR-05 — Bind storage to a host identity

**Proposal.** The host resolves a stable opaque principal within its tenant. Keep password and keyboard-interactive behavior. Add a separate optional SSH provider for public keys. Map an authorized key to the requested account and require verified signed proof before admission. An unsigned offer can only check whether the key is acceptable. Respect setup deadlines, attempt limits, cancellation and revocation.

Bind each user store to a host, tenant, app ID and principal. Only the host chooses those values. Accept bounded logical keys, reject path separators and resolve storage locations inside the host adapter. Separate durable preferences, saved application data and ephemeral session state. Grant shared world data separately. Guest sessions default to ephemeral access. Existing databases stay authoritative.

```ts
// Example calls on an already scoped grant
const options = await settings.read("display")
await settings.write("display", next, { expectedRevision: options.revision })
```

Check authorization, revision, schema and byte quota atomically with the write. Report conflicts for explicit resolution. Migrate a validated copy and commit data with its schema version in one transaction. Require adapters to declare durability and support host-controlled export and deletion. Keep secrets in a host vault. Revision checks cost retries but protect concurrent sessions from lost updates.

**Test.** Run the same isolation and conflict suite on memory and durable adapters. Reuse a display name across tenants, change app IDs and revoke a grant mid-write. Interrupt durable migration and reopen to verify intact data. Reject unsigned, malformed, mismatched, revoked and cancelled SSH attempts.

## ADR-07 — Use one versioned application descriptor

**Proposal.** Use a data-only JSON descriptor, shipped verbatim alongside npm metadata. A trusted host maps entry IDs to approved installed modules. A descriptor can request access. The host grants it independently at activation.

```json
{
  "schema": 1,
  "id": "org.example.reader",
  "version": "2.0.0",
  "taf": "^1.3.0",
  "entry": "reader",
  "lifecycle": { "policy": "drain", "checkpointSchema": 2 },
  "storageSchema": 3,
  "requires": ["settings"],
  "optional": ["audio"],
  "actions": ["find"],
  "events": ["reader.opened.v1"],
  "panels": ["contents"],
  "locales": ["en"],
  "accessibility": { "plain": true },
  "dependencies": {}
}
```

Validate size, types, namespaces, unique identifiers, compatibility ranges and dependency resolution before loading code. Reject unsupported schema versions, arbitrary paths, shell commands, unknown fields and missing required grants. Reserve a namespaced `extensions` object for optional inert metadata. Unknown optional services remain unavailable. Strict fields make typos visible at the cost of explicit schema evolution.

**Test.** Deny audio and confirm the reader starts silently. Deny settings or replace the entry with a relative path and verify zero module loads.

## ADR-08 — Keep execution and release approval under host control

**Proposal.** Admit only trusted code. A worker inherits host account privileges. Verify archive digest against an approved record and check publisher identity, signature and revocation policy before staging. Pin dependencies. Keep operator actions private and bind approval to the exact artifact, generation and current review revision. Recheck at commit. Audit operation, opaque operator ID, versions and outcome without raw prompts, caller text or credentials.

Reject stale worker results. Fence writes on uncertain ownership or commit. Rollback requires a fresh checkpoint that preserves intervening writes. Recovery can require downtime.

**Test.** Substitute an archive, replay an expired approval, return a result after disconnect and interrupt a writer handoff. Expect rejection or fencing with no implicit retry. Inspect logs for secret leakage.

## ADR-10 — Make audio an optional session service

**Proposal.** A missing grant or unsupported backend yields silence. A helper can supply a no-op adapter with explicit support status. Negotiate the intersection of host policy, client support and caller consent. Report bell, synthesis, samples, music, mixing, formats and limits separately. Keep engines outside core.

```ts
const cue = audio.play("reader.open", { channel: "effects", loop: false })
cue.stop({ fadeMs: 50 })
```

Allow only approved app asset IDs. Cap bytes, decoding work, duration, voices and queue depth. Return a handle immediately with pause, resume and idempotent stop. Drop excess cues. Persist per-user music, effects and ambience levels, mute and bell preference through ADR-05. Apply changes immediately. Important cues always have text equivalents.

Use structured browser events after consent and any required user gesture. Restrict native playback to explicitly authorized local sessions. SSH, Telnet and SyncTERM default to silence with optional supported bell. Never send media through terminal bytes. Stop playback and invalidate queued work at transfer, migration or disconnect. Reconnect starts fresh.

**Test.** Compare input order and game state under autoplay denial, overload and backend loss. Mute one of two sessions and verify isolation. Assert byte-identical silent output during binary transfer and no server playback for remote callers.
