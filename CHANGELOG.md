# TAF changelog

## 1.0.0-rc.1

This candidate builds on 0.5.0. Existing application imports, widget names and CLI commands carry forward. See the [release guide](docs/release.md) for the proposed public API and compatibility checks.

- Added TypeScript declarations for the session, application runtime, terminal utilities and all five transports. A standalone consumer compiles against the installed archive and runs an app using the typed host API.
- Fixed screen snapshots changing after a restore. Replacing either half of a wide character now clears the other half. A clipped half becomes a blank and zero-width text fields stay empty.
- Added regression tests for decoder boundaries, session lifetime, nested apps, transfer modes, backpressure and host adapters.
- Added `npm run verify` to run the test suite, check generated JSX, exercise the development server and validate a packed installation.

## 0.5.0

Added the [read-only SQLite Browser](docs/sqlite.md) with a sample music catalog, linked records, schema inspection, a SQL editor, query plans, charts and CSV export.

## 0.4.0

Added the `taf` CLI, project templates, a live browser preview, automatic reload and the Horizon example.

## 0.3.0

Added forms and validation, sortable tables, multiline editing, themes and Signal Logbook.

## 0.2.0

Added layout, keyboard focus, event dispatch and core widgets. Checklist demonstrates navigation and confirmation dialogs.

## 0.1 development series

Introduced the terminal renderer, incremental input, sessions, transports, nested applications, JSX views, Signal Atlas and TinyCode.
