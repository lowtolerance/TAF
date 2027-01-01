# TAF Office

Write, Grid, Deck and Base share a window and a session clipboard. The 1.6 example uses TAF’s public components, including SplitPane, Meter and Sparkline. Run it from the matching framework checkout.

```sh
npm run office                        # start page with your files and four samples
npm run office -- notes.md sales.csv  # open files, or start new ones by name
npm run office -- --profile ansi --mouse none  # 16 colors, CP437, keyboard only
npm run office -- --detect            # graphics and RBI, if your terminal has them
node src/dev/cli.js dev examples/office/app.jsx --size 120x36  # browser preview
```

| Editor | Makes | Opens and saves |
| --- | --- | --- |
| **Write** | Documents with headings, lists, tasks, tables and charts | `.md`, `.txt` |
| **Grid** | Spreadsheets with 113 functions, charts and several sheets | `.csv`, `.tsv`, `.grid` |
| **Deck** | Presentations with themes, transitions and speaker notes | `.deck` |
| **Base** | SQLite databases with forms, filters and SQL | `.db`, `.sqlite` |

Office needs 44×12 cells. Try 120×36 for the outline, slide previews and two editors. Classic ANSI uses a CP437 palette, alternate chart marks and ASCII task boxes. Unicode outside that character set can appear as a question mark. Base needs Node.js 22.13 or newer.

## Try a report in two panes

1. On the start page, open **Market budget.grid**. Use Ctrl+G, enter `B13:F13` and press F3. The five monthly profits add up to 4,235.
2. Choose **Copy summary** from the inspector or Ctrl+K. Press F9, choose **New document** and press F6 to switch to Write.
3. Paste with Ctrl+V. Write inserts a Markdown table. This is a copy, so future spreadsheet edits leave the report alone.

With two tabs F9 immediately pairs them. With more tabs choose a partner, or use **Choose document beside this one** from Ctrl+K. The colored toolbar belongs to the active editor. Click the other pane once to activate it. F6 switches between partners even when fewer than 89 columns fit. Widen the terminal to see both again. Use F10 then Left or Right to resize, hold Shift for five columns, and press Enter or Esc to return to the editor. You can also drag the divider when the client supports it. F9 returns to one editor and keeps both tabs open.

## Find your way around

Press **Ctrl+K** and type what you want. Every command is in that list, with its shortcut. The toolbar, tabs, cells and slides also respond to the mouse.

| Key | Action |
| --- | --- |
| 1, 2, 3, 4 on Home | Start Write, Grid, Deck or Base. F5 refreshes the folder |
| F1 or Ctrl+K | Search commands |
| F9, F6, F10 | Toggle split, switch panes, resize |
| Ctrl+S, Ctrl+O, Ctrl+W, Ctrl+Q | Save, open, close, quit |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut, paste, including between editors |
| Ctrl+F | Find. In Base, filter the table |
| Shift with arrows, or Shift-click | Select. If your terminal keeps Shift for itself, press F8 and use the arrows |
| Ctrl+N, F6 | Start page, next open file |
| Ctrl+B, Ctrl+T, Ctrl+E, Ctrl+L | Bold, italic, code, link. Terminals send Ctrl+I as Tab |

With `--detect`, a client that supports [RBI](../../docs/rbi.md), such as Relay, draws Office from instructions. Line charts become real lines. Add `--no-rbi` to stay in text, for example to copy from a Relay build without `VIEW1`.

Office keeps copied text in the session by default. Use `npm run office -- --clipboard` to allow OSC 52 writes of up to 48,000 UTF-8 bytes while the terminal is writable. The independent `--detect` option negotiates terminal capabilities without granting access to the system clipboard. To paste from another program, use your terminal's paste shortcut.

## Move work between editors

- Copy cells in Grid and paste them into Write or Deck to get a table.
- Click a chart in Grid and choose **Copy for Write or Deck**. The numbers travel with it.
- **Open in Grid** in Base copies a table or a query result into a new workbook.
- **Turn into slides** in Write starts a deck with a slide for each heading.

## Write

Press F4 to search headings and tasks or use **Next open task** from the commands list. From 104 columns and 14 editor rows, the outline shows headings, unfinished items and progress. F3 opens statistics and an optional word goal for this tab. Reading time assumes 200 words per minute. Goals and progress settings stay out of the document. F7 hides the tabs and toolbar for focused writing. Press F7 again to return.

Formatting appears as you type Markdown. Try `# ` for a heading, `- ` for a list, `[] ` for a task, `**bold**`. A table or a `chart` block shows as a picture until the caret enters it. A block you did not edit is saved exactly as it was. HTML, images and other unsupported Markdown stay in the file as source.

````md
```chart
type: line
title: Visitors
,Dry,Rain
May,1800,700
June,2400,950
```
````

Chart types are `column`, `bar` and `line`.

## Grid

Press F3 to inspect up to 200,000 selected cells. The inspector counts blanks, numbers and errors and gives the sum, average, minimum and maximum for numeric values. It plots a trend for 2 to 2,048 ordinary numeric values in row order. The compact dialog replaces the panel below 80 columns or 16 editor rows. Clipped numbers display # marks to avoid misleading amounts.

Start a formula with `=`. While it waits for a value, use the arrows or click to choose cells. Tab completes a function name. Besides the usual functions, `SPARK(A1:A9)` draws a small trend and `BAR(3, 10)` a progress bar.

A CSV file only holds values. If a sheet has formulas, formatting or charts, Grid offers a `.grid` workbook when you save. Codes such as `00123` stay text. A sheet holds up to 100,000 rows and 702 columns.

## Deck

F4 opens a slide sorter. Use the arrows to select, Shift+arrows to move, G to search, N to add, D to duplicate or Delete to remove. Enter edits the selected slide. Click a preview to select it and click again to edit. Small windows show a list. F3 switches between the slide and its speaker notes.

A `.deck` file is Markdown. `---` separates slides, `???` starts the notes and `|||` starts a second column. **F5** presents.

| While presenting | |
| --- | --- |
| Right, Space or click | Next point or slide. Left goes back |
| A number and Enter | Jump to that slide |
| S, B, Esc | Notes and timer, blank screen, leave |

Notes appear on the same screen as the slide. S also shows progress and, from 72 columns, the next title. Blanking hides both notes and the slide.

## Base

F3 profiles the selected field on the loaded table page (up to 200 rows) or the returned query results (up to 1,000). Check the row range before using **Copy summary**. Inspection never runs a query or saves an in-progress edit. Use **Switch table or view** in Ctrl+K to browse by name.

Every confirmed change is written at once. Ctrl+Z undoes edits, new records and deletions made in the table or form. It cannot undo SQL statements or changes to columns and tables, and Base asks before running those. The sample database is temporary. Use **Save a copy as…** to keep it.

Queries run in a separate process and stop after eight seconds.

## Your files

Saving swaps in a complete file, so a crash cannot leave half of one. Office asks before it replaces a file that another program changed. If the terminal closes with unsaved work, it is kept beside the original as `name.recovered.md` or the corresponding file type. Recovery switches a CSV or TSV draft to `.grid` when formulas, formatting, charts or other sheets would be lost.

`npm run dev` also lists Office. That browser preview cannot reach your files. Saved Write, Grid and Deck tabs can be reopened from **Saved this session** or Ctrl+O until that session ends. A temporary Base database lasts only while its tab is open.

## Source

| File | Role |
| --- | --- |
| `app.jsx`, `home.js`, `dialogs.jsx` | Window, start page, commands, files |
| `rich.js`, `flow.js`, `pane.js` | Text model, layout and painting, keyboard and mouse |
| `markdown.js`, `write.js`, `write-outline.js` | Markdown and the document editor |
| `formula.js`, `workbook.js`, `grid.js` | Evaluation, sheets and CSV, the spreadsheet editor |
| `slides.js`, `deck.jsx` | Slide format and layout, the editor and the show |
| `base.js`, `base-runner.js` | Database editor, SQLite process |
| `inspect.js` | Shared Grid and Base statistics and compact controls |
| `charts.js`, `bigtext.js`, `theme.js` | Charts, large headings, colors |

Edit the `.jsx` files and run `npm run build:jsx`.
