# Schema 1 discovery

Use @lowtolerance/taf/manifest. This directory retains the earlier import path for compatibility. Run node --test planning/1.3/manifest/manifest.test.js.

Descriptors use a namespaced ID, symbolic entry, printable ASCII label, numeric release triples and exact or caret 1.x compatibility. They support versioned events, named actions and panels, declared grants, locales, lifecycle, checkpoint/storage versions, plain presentation and exact dependency pins. Cycles, unknown fields and missing pins fail closed.

See [the host contract](../../../docs/foundations.md) for discovery and launch policy. Installation and general version range resolution remain deferred.
