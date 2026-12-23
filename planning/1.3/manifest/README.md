# Manifest experiment

Run `node --test planning/1.3/manifest/manifest.test.js`. This strict ADR-07 subset accepts schema 1, the literal target `^1.3.0`, numeric release triples, an ASCII label, a namespaced ID, a symbolic entry and unique required/optional service names.

Pass JSON strings, a trusted Map keyed by app ID with {entry, version, app}, and a synchronous host policy returning a Map of usable services or undefined to deny. Discovery and launch each consult policy. The host supplies a push callback. Keep the catalog private. Descriptors never supply import paths. This checkout experiment assumes trusted preinstalled modules. Dependency resolution, full version ranges and installation remain deferred.
