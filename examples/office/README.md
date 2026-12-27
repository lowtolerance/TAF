# TAF Office

Four editors in one text-mode window, built with TAF's public API. It has no dependencies.

```sh
npm run office                        # start page with your files and four samples
npm run office -- notes.md sales.csv  # open files, or start new ones by name
```

| Editor | Makes | Opens and saves |
| --- | --- | --- |
| **Write** | Documents with headings, lists, tasks, tables and charts | `.md`, `.txt` |
| **Grid** | Spreadsheets with 113 functions, charts and several sheets | `.csv`, `.tsv`, `.grid` |
| **Deck** | Presentations with themes, transitions and speaker notes | `.deck` |
| **Base** | SQLite databases with forms, filters and SQL | `.db`, `.sqlite` |

You need a UTF-8 terminal of at least 44×12 cells. 100×30 with 24-bit color looks best. Classic CP437 clients can type and read, but some chart glyphs have no equivalent there. Base needs Node.js 22.13 or newer.

## Find your way around

Press **Ctrl+K** and type what you want. Every command is in that list, with its shortcut. The toolbar, tabs, cells and slides also respond to the mouse.

| Key | Action |
| --- | --- |
| Ctrl+S, Ctrl+O, Ctrl+W, Ctrl+Q | Save, open, close, quit |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut, paste, including between editors |
| Ctrl+F | Find. In Base, filter the table |
| Shift with arrows, or Shift-click | Select. If your terminal keeps Shift for itself, press F8 and use the arrows |
| Ctrl+N, F6 | Start page, next open file |
| Ctrl+B, Ctrl+T, Ctrl+E, Ctrl+L | Bold, italic, code, link. Terminals send Ctrl+I as Tab |

Office keeps copied text in the session by default. Use `npm run office -- --clipboard` to allow OSC 52 writes of up to 48,000 UTF-8 bytes while the terminal is writable. The independent `--detect` option negotiates terminal capabilities without granting access to the system clipboard. To paste from another program, use your terminal's paste shortcut.

## Move work between editors

- Copy cells in Grid and paste them into Write or Deck to get a table.
- Click a chart in Grid and choose **Copy for Write or Deck**. The numbers travel with it.
- **Open in Grid** in Base copies a table or a query result into a new workbook.
- **Turn into slides** in Write starts a deck with a slide for each heading.

## Write

Formatting appears as you type Markdown: `# ` for a heading, `- ` for a list, `[] ` for a task, `**bold**`. A table or a `chart` block shows as a picture until the caret enters it. A block you did not edit is saved exactly as it was. HTML, images and other unsupported Markdown stay in the file as source.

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

Start a formula with `=`. While it waits for a value, use the arrows or click to choose cells. Tab completes a function name. Besides the usual functions, `SPARK(A1:A9)` draws a small trend and `BAR(3, 10)` a progress bar.

A CSV file only holds values. If a sheet has formulas, formatting or charts, Grid offers a `.grid` workbook when you save. Codes such as `00123` stay text. A sheet holds up to 100,000 rows and 702 columns.

## Deck

A `.deck` file is Markdown. `---` separates slides, `???` starts the notes and `|||` starts a second column. **F5** presents.

| While presenting | |
| --- | --- |
| Right, Space or click | Next point or slide. Left goes back |
| A number and Enter | Jump to that slide |
| S, B, Esc | Notes and timer, blank screen, leave |

Notes appear on the same screen as the slide.

## Base

Every change is written at once. Ctrl+Z undoes edits, new records and deletions made in the table or form. It cannot undo SQL statements or changes to columns and tables, and Base asks before running those. The sample database is temporary. Use **Save a copy as…** to keep it.

Queries run in a separate process and stop after eight seconds.

## Your files

Saving swaps in a complete file, so a crash cannot leave half of one. Office asks before it replaces a file that another program changed. If the terminal closes with unsaved work, it is kept beside the original as `name.recovered.md`.

`npm run dev` also lists Office. That browser preview cannot reach your files, so work there lasts until it closes.

## Source

| File | Role |
| --- | --- |
| `app.jsx`, `dialogs.jsx` | Window, start page, commands, files |
| `rich.js`, `flow.js`, `pane.js` | Text model, layout and painting, keyboard and mouse |
| `markdown.js`, `write.js` | Markdown and the document editor |
| `formula.js`, `workbook.js`, `grid.js` | Evaluation, sheets and CSV, the spreadsheet editor |
| `slides.js`, `deck.jsx` | Slide format and layout, the editor and the show |
| `base.js`, `base-runner.js` | Database editor, SQLite process |
| `charts.js`, `bigtext.js`, `theme.js` | Charts, large headings, colors |

Edit the `.jsx` files and run `npm run build:jsx`.
