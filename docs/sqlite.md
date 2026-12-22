# SQLite Browser

Explore an existing SQLite file in a TAF terminal session or in the browser. The database connection is **read-only**. Tables, the SQL editor, charts and the record inspector all use the same TAF app. The web preview adds mouse input, file selection and CSV downloads.

Use **Node.js 24.22 or newer** for the complete experience. SQLite Browser needs the built-in `node:sqlite` authorizer. Opening web snapshots also needs `DatabaseSync.deserialize`. The CLI checks for the authorizer, and older builds can still run the other TAF examples. No database server, npm runtime dependency or separate SQLite executable is needed.

## Start with the sample

From a TAF checkout, choose one command.

```sh
npm run sqlite
npm run sqlite:web
```

For the web version, open [the local browser](http://127.0.0.1:3000) or use the printed URL. In a terminal, use at least 40×15 cells. A wider terminal shows the explorer alongside the data. Each session starts with a fresh in-memory music catalog called `groove.sqlite`.

1. Press **Enter** on the first album, then **1** to follow its link to the artist. Press Escape twice to return to the grid.
2. Press **/**, type `jazz` and press Enter. Select a column with Left or Right. Press Space to sort. Escape removes the filter.
3. Press **S** for columns, foreign keys, indexes and the creation SQL.
4. Press **Q** to see a join and an aggregation. The sample query runs on first open. Press **F8** to chart average album prices. Left and Right switch metrics.
5. Close the chart with Escape. Press **Ctrl+U** to clear the SQL editor, paste the query below and press **F5**. Try **F6** to inspect the query plan.

```sql
SELECT ar.name AS artist, SUM(t.plays) AS plays
FROM tracks AS t
JOIN albums AS a ON a.id = t.album_id
JOIN artists AS ar ON ar.id = a.artist_id
GROUP BY ar.id
ORDER BY plays DESC;
```

## Open a file

The terminal and web commands accept an existing local database path. Quote paths containing spaces.

```sh
npm run sqlite -- ./music.db
npm run sqlite:web -- ./music.db --port 3100
```

If you installed the package in a project, the equivalents are `npx --no-install taf sqlite ./music.db` and `npx --no-install taf sqlite ./music.db --web`. Missing files produce an error. The browser never accepts a server filesystem path from the page. When starting with a local database path, the web command uses loopback only. Use **R** in the grid to reload the schema and data after changes from another connection.

**Open database** in the web toolbar sends a copy of a file up to 16 MiB to the preview server. Use a trusted, standalone SQLite 3 backup. A live database can have recent changes in a separate write-ahead log. For that case, open the local path with the CLI or first create a consistent backup using SQLite's backup facility. The preview keeps an uploaded snapshot in memory for its session. Restarting or disconnecting loses the snapshot and history. To explore private data on your own computer, run the CLI locally.

## Controls

| Key or action | Effect |
| --- | --- |
| Tab or Shift+Tab | Switch between the object list and grid, or between SQL and results |
| Arrow keys | Move within the current pane. Left and Right scroll wide results |
| Enter | Open a selected object, inspect a row or recall a query |
| Home, End, PgUp, PgDn | Navigate within the visible dataset or scroll a panel |
| `[` and `]` | Load the previous or next 50-row page |
| `/`, then Enter | Apply a literal substring filter across all non-BLOB columns. SQLite's default case folding covers ASCII |
| Space or click a data header | Cycle through ascending, descending and original order across the filtered table |
| Double-click a row | Inspect its values, types and links. Use Left or Right for the adjacent loaded row |
| 1–9 in the inspector | Follow a numbered foreign key. Escape retraces up to eight levels |
| B, S, Q or F2, F3, F4 | Choose data, schema or SQL. Use the function keys while editing text |
| F5 or Ctrl+R | Execute one statement. Ctrl+Enter also works on the web |
| F6 or Ctrl+P | Run EXPLAIN QUERY PLAN |
| F7 | Recall one of the last 25 successful queries for this session |
| F8 | Chart the numeric columns in the loaded page or result. Left and Right switch metrics |
| Ctrl+U | Clear the editor or filter |
| Ctrl+Z, Ctrl+Y | Undo or redo edits. Pasting into the preview counts as one edit |
| X | Export the current page or result when outside text entry |
| F1 or ? | Show help |
| Escape | Cancel a running query, close a panel, clear a filter or leave the app |

On a narrow display, use **≡** or Tab to reveal the object list. On touch screens use **Type** to open the keyboard. Browser shortcuts can take precedence, so the toolbar provides clickable keys.

## Query and export limits

- The editor accepts 8,192 code points. Run one read-only statement at a time. SELECT, WITH, EXPLAIN and selected schema metadata queries work. SQLite's authorizer rejects writes, attachments, extension loading and connection changes. User files also open in SQLite read-only mode.
- Each session runs SQLite in a separate process. A five-second deadline stops long operations. A fresh connection opens on the next request after cancellation or timeout. A full-table substring filter, row count or sort on a very large table may hit the deadline. Use indexed SQL predicates and LIMIT for large datasets.
- Tables load 50 rows per page. SQL previews show up to 500 rows. For reproducible paging, specify a unique ORDER BY in SQL with LIMIT and OFFSET. A chart uses the loaded rows, scales positive and negative values around zero and leaves the original value labels intact.
- Text previews show up to 4,096 UTF-16 units. Binary values show their size and up to 2,048 bytes as hex in the inspector. The browser rejects very large results and marks clipped fields. Select a smaller projection or use SQLite's substr function to inspect a portion.
- **Export CSV** downloads only the current data page or the displayed SQL result. In a terminal, launch with `npm run sqlite -- ./music.db --csv ./page.csv`, then press X outside the editor. TAF creates the named file exclusively and refuses to overwrite it. It declines exports containing clipped values. NULL becomes an unquoted empty field, empty text is quoted, binary values use hex literals, and spreadsheet formula prefixes in text are escaped with a leading apostrophe.

The browser is a development tool for trusted files and users. Its server provides no authentication or TLS. Keep it on loopback or behind private access controls. For the implementation, see [the application](../src/sqlite/app.js), [cell renderer](../src/sqlite/render.js) and [SQLite connection](../src/sqlite/database.js).

## Embed in a TAF session

```js
import { runApp } from '@lowtolerance/taf/runtime'
import sqlite from '@lowtolerance/taf/sqlite'

await runApp(session, sqlite, {database:'/path/to/music.db', title:'music.db'})
```

The host supplies the path. Omit it for the in-memory catalog. An optional `download(filename, csv)` service receives CSV output. The host controls where the data goes.
