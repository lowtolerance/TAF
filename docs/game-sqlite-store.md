# Durable game saves with SQLite

On the Node host, import `openGameStore` from
`@lowtolerance/taf/game/sqlite-store`. It uses the built-in `node:sqlite`
module. Keep that entry point out of the browser bundle. Pass the handle
as `store` to `openPersistentWorld` in `@lowtolerance/taf/game/persistent`.
Keep the handle open while serving accounts and close it after closing
all worlds that use it.

Use a host-selected path in a private local directory with room for
SQLite's journal. Start with a new, dedicated file. The adapter labels
the file with an application ID and schema version. An unrelated schema,
incompatible version or altered table causes an error. The host controls
all keys and namespaces. Namespaces isolate records for different games
or seasons within a file. They provide no access control between processes
that can open the file.

## Resolve a competing save

This short example uses a standalone key for a shared counter. A caller
who reads a stale version must reload the record and recompute the move.
Use the world's own transaction logic for live game records.

```js
import {openGameStore} from '@lowtolerance/taf/game/sqlite-store'

const store = openGameStore('tides.sqlite',{namespace:'season-1'})
try {
  const old = store.load('visits')
  const visits = old?.value ?? 0
  if (Number.isSafeInteger(visits) && visits>=0 && visits<Number.MAX_SAFE_INTEGER) {
    const saved = store.commit('visits',old?.version ?? 0,visits+1)
    if (!saved) console.log('Another host saved first. Reload before retrying.')
  }
} finally {
  store.close()
}
```

- `load(key)` returns null for a missing key. A saved JSON null has an
  explicit version and value. Returned records are detached and frozen.
- `commit(key,expectedVersion,value)` creates a missing record only when
  the expected version is zero. The initial version is one. Every successful
  replacement increments it. True means the transaction committed. False
  means a version conflict. A single key is the atomic unit. Store all
  dependent state together.
- Keys and namespaces accept 1–128 ASCII letters, digits, periods, hyphens,
  underscores, colons and slashes. The default namespace is `default`.
- Use plain JSON up to 8 MiB of UTF-8 per record with at most 32 levels
  beneath the root. The adapter rejects sparse arrays, custom serializers,
  accessors, nonfinite numbers and reserved prototype keys. A malformed
  existing value throws on both reads and writes. Preserve a damaged file
  for recovery instead of initializing a fresh world over it.
- `close()` is idempotent. Access after closing throws. Use `:memory:`
  only for a single temporary connection. Each such handle starts empty.

## Host behavior

Each write uses `BEGIN IMMEDIATE` before checking the stored version.
This lets independent local writers use the same file without overwriting
each other's committed actions. The connection requests SQLite's
`synchronous=EXTRA` durability setting. Durability depends on the operating
system and storage honoring flushes. Back up the file with a consistent
SQLite snapshot or stop all writers and close every handle before copying.

Calls are synchronous. The `busyMs` option sets SQLite's lock wait to
0–5,000 milliseconds and defaults to 150. A lock timeout or I/O failure
throws. Handle errors separately from a version conflict and reload before
resuming. Use an isolated host worker when a lock wait could block rendering
or input for unrelated callers. Keep transient animation and per-frame
render state outside the save.
