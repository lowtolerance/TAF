# A12–A14 · Board intelligence

Daybreak gives callers one place to check a board's news, apps, files,
events and help. The briefing and keyboard search work offline. The host
chooses which public descriptions to include and who may see each one.

From a source checkout, run `npm run demo:board` in an interactive terminal.
Try `/`, type `ferry`, then press Enter. Down highlights the radio swap.
Enter shows its details. A second Enter returns `swap` to the demo, which
prints the ID and exits. All the harbor material is fictional.

| Key | Result |
| --- | --- |
| Up, Down, PgUp, PgDn, Home, End | Move through the briefing or matches |
| / | Start a new search. Backspace edits. Enter with no text restores the briefing |
| ? | Ask a question across the authorized briefing. Enter retrieves matching sources locally |
| Enter | Show details, then explicitly return the selected ID from details |
| M | Mark or unmark a result, up to three in selection order |
| C | Compare marked entries, or the highlighted entry and up to two following it |
| 1, 2, 3 | Read the corresponding source from a comparison or question |
| F3 | Review a local explanation or comparison when enabled. Questions need a separate opt-in |
| PgUp, PgDn | Page through details, evidence or an answer |
| Y | Send once from the last review page |
| N | Discard the review |
| Esc | Cancel editing, review or generation, go back one screen, or leave the list |

### Checking an answer

R2 shows the cited excerpts or original records before the model's text.
Quoted originals use the same printable escapes as the review. In a
comparison or question, an entry labelled S2 still opens with 2 even when
it appears first. Only Enter from a detail screen returns a host ID.

Daybreak checks common time forms (including noon and midnight), numeric
dates, currency amounts, percentages and point totals against the cited
excerpts. For example, a reference to a ferry that departs at nine cannot
support a generated departure at noon. A missing value, mismatched label
or malformed response leaves the local originals available. This is a
limited text check. It can reject equivalent formats, miss paraphrases or
accept a value attached to the wrong fact. Use the original for decisions.

The panel uses ANSI 16 colors, text labels and a selection marker. It fits
40×14. At 22 rows and above it adds a decorative harbor skyline. Plain
output skips the artwork. Below 40×14 callers can resize or exit. Resizing
during a review cancels that review.

## Ask Daybreak

Press **?**, type **When is the radio swap?** and press **Enter**.
Read the event time and location directly from S1. Use **1** to inspect
the original, then **Enter** to request it from the host. **Esc** returns
to the previous view. Try **Where does the ferry leave?** to see two
sources. The panel accepts up to 80 printable ASCII characters. Avoid
passwords and private information. Plain terminals may keep a transcript.

The panel looks across the whole authorized briefing, even if a previous
search narrowed the list. It ignores common English question words,
counts distinct words in the title, kind and summary, and shows up to
three entries tied for best coverage. Title matches break ties, followed
by briefing order. A match can cover only part of the question. This
local lookup works with AI off. It does not infer missing facts. With no
matches, edit the question and retry. No model request is available.

Hosts that already enable explanations must also pass
`allowQuestionText: true` to `runBoard` to offer model answers. The demo
sets this only when started with a [local model](#optional-local-explanations).
**F3** previews the exact question and excerpts. **Y** on the last page
sends those values with fixed instructions. **Esc**, **N** or resizing
before confirmation cancels. **Esc** during generation stops the request.
Check the cited originals before acting. A valid reference establishes
that an entry was supplied, without establishing the accuracy of the answer.

### Question API

The optional subpath `@lowtolerance/taf/ai/ask` exports `createAsk`.
The lower-level service accepts the same options as `createBoard`.
Give it its own explicit policy for questions. Omit the provider and
`enabled` for entirely local use.

```js
import {createAsk} from '@lowtolerance/taf/ai/ask';

async function lookup(identity, items, authorize, question) {
  const ask = createAsk({identity, items, authorize});
  try {
    const review = await ask.prepare(question);
    return await ask.answer(review);
  } finally {
    ask.dispose();
  }
}
```

The API accepts up to 80 UTF-16 units, normalizing Unicode for matching
only. With a trusted provider enabled, show `review.question` and all of
`review.evidence` before calling `ask.answer(review, {confirm: true, signal})`.
Only the question and the numbered public excerpts accompany the fixed
instructions. There is no history. New questions supersede old reviews.
Each answer consumes its review. A malformed citation or timeout returns
the local excerpts. Use `ask.sources(review, result.refs)` to resolve the
citations in order and check current access again before opening a record.
Discard stale answers after a grant change. End the session on logout.

## Add the panel to a host

Pass the `ui` received by `runApp` to `runBoard`. Await it while the parent
menu is suspended, using the same terminal and input reader. Supply a fresh
host invocation and a synchronous policy for this caller.

```js
import {runBoard} from '@lowtolerance/taf/ai/board-ui';

async function openBriefing(ui, host, publicItems, canRead, openItem, grant) {
  const id = await runBoard(ui, {
    identity: host.identity,
    items: publicItems,
    authorize: canRead,
    grant
  });
  if (id === null || grant?.aborted || host.identity.signal.aborted) return;
  if (canRead(id, host.identity) === true) await openItem(id, host.identity);
}
```

The panel returns a string ID on explicit selection or `null` on exit or
revocation. The host must look up that ID against its current catalog and
enforce the operation's permission at the point of use. Keep actions in the
host. Never use the title, the summary, an answer or an arbitrary ID as a
path, command or URL. Give changed content a new ID or replace the session.

- Supply up to 256 items. Each needs a unique ID of 1–96 ASCII characters.
  Start with a letter or digit and continue with letters, digits, periods,
  underscores, colons or hyphens.
- Set `kind` to `post`, `app`, `file`, `event` or `help`. Use an app entry for a
  door. Supply a nonblank single-line `title` and `summary` up to 96 and 384
  UTF-16 code units respectively. Control and format characters are
  rejected. Prefer ASCII for CP437 clients. The optional `priority` is an
  integer from 0 to 100 and defaults to zero.
- Publish only text suitable for the caller and for possible local review.
  Exclude private messages, personal details, file contents, credentials and
  hidden operational fields. The panel cannot recognize sensitive text
  embedded in a public title or summary.
- `authorize(id, identity)` grants visibility only on synchronous `true`.
  Throwing or returning a promise denies access. Keep this callback cheap,
  deterministic and free of side effects. The board checks it before
  projecting visible records, during search, on reads, and around model
  requests. Newly granted items need a fresh snapshot.
- Pass an optional `grant` AbortSignal and revoke it on access changes.
  Revocation or ending the invocation cancels outstanding work and closes
  the panel. Clear any copied results and redraw your parent screen when
  the panel closes. Cancellation cannot retract data already shown or sent.

## Use the local index separately

```js
import {createBoard} from '@lowtolerance/taf/ai/board';

async function findFiles(identity, items, authorize) {
  const board = createBoard({identity, items, authorize});
  try {
    return await board.search('file tide');
  } finally {
    board.dispose();
  }
}
```

Five local [A11 workers](ai-1.8.md) rank allowed records in their own areas.
A sixth merges their ordered indexes. With an empty query, the merge takes
one entry from each area before taking second entries, ordered by priority
within each round. With a query, every whitespace-separated term must match
somewhere in the title, kind or summary, ignoring case. Matching title
phrases and terms get a boost. Source order breaks ties. Queries are limited
to 80 UTF-16 code units. A session supports four outstanding search jobs.

`search()` returns a frozen array of detached public records. `read(id)`
rechecks the policy and returns the record or `null`. Keep the session scoped
to one invocation. Dispose of it when the caller leaves.

## Optional local explanations

For a running loopback service, use `npm run demo:board -- --ollama MODEL`
or `npm run demo:board -- --llama MODEL` with an installed model name. No
service starts automatically. The demo imports the local adapter only when
requested. The adapters use ports 11434 and 8080 respectively.

For a host, pass both `enabled: true` and a trusted local `provider` to
`runBoard` or `createBoard`. Use `ollamaVision` or `llamaCppVision` from
`@lowtolerance/taf/ai/vision-local`. Custom providers run with host privileges.
Verify their destination, retention and cancellation behavior. The default
model timeout is 15 seconds. Set `timeoutMs` to change it.

The panel uses the A9 document review. It shows numbered excerpts of one
selected kind, title and summary, escaping non-ASCII evidence for review.
The model receives a fixed instruction, an empty question, a line and word
count and those excerpts. The board omits caller identity, item ID, search
terms, priorities, other records and history. It supplies no action tools.
Compare the answer with the displayed source. Citation checks validate
reference IDs and cannot establish factual accuracy. Invalid output or
timeouts leave the local details available.

For a custom UI, check `board.available`, call `board.inspect(id)`, show the
review summary and every evidence line, then wait for explicit approval.
Pass the original review once to
`board.explain(review, {confirm: true, signal})`. Keep generated text separate
from controls. A fresh inspection, search or `board.discard()` invalidates a
pending review and aborts active generation. Handle cancellation and
permission errors without displaying stale results.

## Compare sources

Try **/**, type **ferry**, press **Enter**, then **C**. Daybreak lists
the schedule change and radio swap with their original summaries. Press
**2** to read the second source, **Esc** to return or **Enter** from its
detail view to send that choice back to the host. To compare specific
results, mark two or three with **M** before pressing **C**. A new search
clears marks. These controls also work in plain text with AI off.

When enabled, **F3** on a comparison previews the evidence for a fixed
request to compare the items and describe when each is useful. On the
last page, **Y** sends the listed references and text with the system
instructions. **N**, **Esc** or a resize during review cancels it. The
request excludes the search phrase, record IDs, ranks and caller identity.
Use only host-approved public titles and summaries. There is no conversation
history. The response includes references such as S1 and S2. The host checks
that each reference exists. It cannot verify whether the model interpreted
the evidence correctly. Always consult the original records.

### Using the guide service

```js
import {createGuide} from '@lowtolerance/taf/ai/guide';

const guide = createGuide({identity, items, authorize, enabled, provider});
try {
  const matches = await guide.board.search(query);
  if (matches.length >= 2) {
    const review = guide.review(matches.slice(0, 3).map(item => item.id));
    const approved = guide.available && await askAfterReview(review.evidence);
    if (!guide.available || approved) {
      const result = await guide.explain(review, {confirm: approved});
      const sources = guide.sources(review, result.refs);
      if (sources.length) showComparison(result, sources);
    }
  }
} finally {
  guide.dispose();
}
```

Use a new guide per host invocation. A review holds one to three distinct
authorized entries in order. After a search, only matches from the latest
query are eligible. Review handles are single use. Replacing the selection,
changing the search, starting a single-entry inspection or discarding the
review invalidates the old handle. **Esc** also aborts a pending comparison.
Call `guide.sources(review)` again before display or navigation, recheck
the chosen ID at the host and drop stale content on logout. If any source
loses access, the comparison is invalid even when the reply cited a different
entry. Model timeouts and malformed citations leave the local entries
available. A reply can supply text and references only. It never launches
an application.
