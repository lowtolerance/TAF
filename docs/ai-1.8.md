# Experimental AI in TAF 1.8

A1 provides a per-session service, A2 adds two local HTTP adapters and A3
provides JSX components. A4 adds opt-in memory. A5 adds a separate agent service.
A6 adds search with optional semantic ranking. A7 adds persistent story worlds.
Nothing is installed or started by importing TAF.
Use one Assistant per caller. Unmount it on logout or when changing grants
or providers. Keep the application usable when the service is unavailable.

```jsx
import {createAI} from '@lowtolerance/taf/ai';
import {ollama, llamaCpp} from '@lowtolerance/taf/ai/local';
import {Assistant} from '@lowtolerance/taf/ai/ui';

function sessionAI(granted, model) {
  if (granted !== true) return createAI();
  return createAI({enabled:true, provider:ollama({model}), timeoutMs:30000});
}

function Help({ai}) {
  return ai.available ? <Assistant ai={ai}/> : <text>Press F1 for the manual.</text>;
}
```

Pass the name of an already installed local model to a running Ollama server
(port 11434). For llama-server use `llamaCpp({model, port:8080})` with its
configured model alias. Both adapters use IPv4 loopback, refuse redirects
and require a complete stream. Use a trusted local server and local model.
The server controls its own logging and upstream routing. TAF does not
download weights or retry through another provider.

For a custom trusted provider, supply an async generator accepting
`(messages, {signal})` that yields text and stops work on abort.
Use `await ai.complete([{role:'user',content:'Hello'}])` or iterate
`ai.stream(messages, {signal})`. Disabled calls return "AI is off.".
The API accepts 1–32 messages and limits each message and the total reply
to 8192 UTF-16 units. Handle errors and treat raw replies as untrusted text.

Assistant sends on Enter and cancels on Escape. It sends up to seven
previous completed exchanges plus the current question. Cancelled and failed
turns are discarded. Conversation displays the tail using printable ASCII,
with unsupported characters replaced by question marks. Prompt and Conversation
can also be composed separately. Without a memory handle, chat history lives
only in the mounted Assistant. Plain `createAI` never executes tools.

Run `node --test test/ai.test.mjs` for synthetic loopback and headless UI checks.

## A4 — opt-in memory

Memory is a separate decision from enabling AI. Ask before saving conversations
and tell the caller which provider and context sources the host uses. Give
each caller a distinct authenticated identity. Omit memory for anonymous
accounts, reused IDs, and anyone who declines. Never accept the user, app,
tenant, grants or database path from a model or a prompt.

### Host setup

Use a host-owned store. The default adapter is temporary and local to that
store. For persistence, use the existing SQLite adapter on a trusted database
with restricted file access. SQLite stores the text in plaintext. The host owns
the connection, its backups and its file retention policy.

```js
import {DatabaseSync} from 'node:sqlite';
import {sqliteSettings} from '@lowtolerance/taf/settings';
import {createMemoryStore} from '@lowtolerance/taf/ai/memory';
import {createAI} from '@lowtolerance/taf/ai';

const db = new DatabaseSync('assistant.db');
const store = createMemoryStore({adapter:sqliteSettings(db), ttlMs:7*86400000});

// Use identity from createInvocation(). Only the host chooses these grants.
function startAI(identity, provider, {allowAI, saveChat, readHelp, readEvents}) {
  if (allowAI !== true) return createAI();
  const memory = saveChat === true ? store.open(identity, {
    appNotes:readHelp === true,
    shared:readEvents === true ? ['events'] : []
  }) : undefined;
  return createAI({enabled:true, provider, memory});
}
```

Create the service once per invocation and pass it to Assistant. Dispose
the invocation on logout or a grant change. This cancels pending requests
and revokes the handles. Close the database after all sessions end. A custom
createView host must clear old screen cells each frame as runView does.

| Handle held by the host | Scope | What goes to the provider |
| --- | --- | --- |
| `store.open(identity)` | Tenant, app and user | Private notes and up to seven complete exchanges |
| `store.app(identity)` | Tenant and app | Notes when appNotes is explicitly true |
| `store.shared(identity, 'events')` | Tenant and named group across apps | Notes when events is in the shared grant |

Use `store.app(identity).remember('Help desk opens at 9')` or
`store.shared(identity,'events').remember('Game night is Friday')` for curated
facts. Keep these writer handles on the host. A caller's chat never writes to
either scope. The host may grant up to four distinct groups. Use a different
group for each audience. Changing grants does not redact past replies that
quote a source. Clear private chat when changing access if needed.

### Terminal controls

| Command | Action |
| --- | --- |
| `/memory` or `/memory 2` | Review private notes locally by page |
| `/chat` | Return to the conversation |
| `/remember TEXT` | Save a private note |
| `/forget ID` | Request removal of one private note |
| `/clear` | Request removal of all private turns and notes for this app |
| `/confirm` or `/cancel` | Confirm or abandon a pending deletion |
| `//help` | Send the literal text /help to the provider |

These commands apply only in memory mode. Commands stay local. Notes may
be sent on subsequent questions. Forgetting a note leaves prior replies
intact. Clearing removes active content and retains a revision marker to
reject late writes. Neither operation erases provider logs, backups or
copies already displayed on other terminals.

### Programmatic use and limits

With memory bound, send optional leading system messages and **one new user
message** each time. The service loads the conversation itself. Notes are
quoted as untrusted data in the latest user message, never as system text.
They can still influence the answer. Within a 4096-unit note budget, private
notes come first, then app notes, then granted groups in order, newest first
per scope. Whole notes and whole exchanges are omitted when needed to keep
the original question and system messages intact.

Only a successful stream consumed to completion with a nonblank reply saves
a turn. Timeouts, cancellation and early exit leave no partial turn. Conflicts
reject the write. Refresh with `memory.read()` before trying again. The API
returns copies of messages, note IDs and text, and the current revision.
Use `memory.clear(revision)` after a review to guard against concurrent edits.

A scope holds up to 16 notes of 512 UTF-16 units each. Notes and exchanges
expire individually after 30 days by default. The host can set ttlMs to a
positive integer up to 365 days. Expired items are pruned on the next read
or write. There is no background cleanup. An inactive database can retain
expired text until accessed.

Run the focused checks from the repository root with
`node --test test/ai.test.mjs test/ai-memory.test.mjs test/ai-memory-ui.test.mjs test/ai-memory-disk.test.mjs`.
The restart test opens a disposable SQLite file in a second Node process.
It skips when node:sqlite is unavailable.

## A5 — permission-controlled agents

From a checkout, run `npm run demo:ai`. The [offline example](../examples/ai-agent/app.js)
uses a scripted provider and temporary TAF preferences. Try `show color`,
then `set amber`. Check the proposed tool and value, type the displayed
`YES` and number, and press Enter. Try `set cyan` and press N. The header
should stay amber. F10 exits and discards the session.

### Connecting a host

Create one agent per authenticated invocation. Keep the tool definitions,
approval channel and policy under host control. The following host binds
one optional setting. Supply a trusted provider and a live policy function
for this caller. `session` is a TAF invocation with the preferences service.

```jsx
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {AgentAssistant, createApprovalChannel} from '@lowtolerance/taf/ai/approval';

function launch(session, provider, canEdit) {
  const approvals = createApprovalChannel();
  const ai = createAgent({
    enabled:true, identity:session.identity, provider,
    tools:[{
      name:'setCompact', effect:'write',
      description:'Set compact layout for this account.',
      parameters:{compact:'boolean'},
      execute({compact}, {signal}) {
        signal.throwIfAborted();
        session.services.preferences.update(1,old=>({...old,compact}));
        return 'Saved';
      }
    }],
    authorize:(request,identity) =>
      request.name === 'setCompact' && canEdit(identity) === true,
    approve:approvals.approve
  });
  return () => <AgentAssistant ai={ai} approvals={approvals}/>;
}
```

Leave the service out entirely or use `createAgent()` when disabled. Keep
manual controls available. Dispose the invocation at logout and replace both
the service and channel when changing callers. A4 memory is optional and
must use the same invocation signal. Only the original question and final
answer are committed. An answer can quote a tool result.

### Host policy and review

* Register trusted, narrowly scoped functions only. A read must have no side
  effects. The host decides which descriptors a provider may see by choosing
  the tools at construction. All registered descriptors go to the provider.
* A synchronous `authorize(request, identity)` must return exactly true.
  Missing, throwing and asynchronous policies deny access. Checks may run
  repeatedly before dispatch, after execution and around subsequent model
  requests. Use a side-effect-free policy. A permitted read runs automatically.
* Every write additionally needs a fresh `approve(request, context)` returning
  true, possibly asynchronously. Never let the model or an untrusted app
  supply this hook. In the ANSI component, Left and Right page through the
  exact escaped arguments. Only the last page accepts the displayed code.
  Esc, N, unmatched Enter, an unmounted prompt or less than 40×7 cells deny.
  The code distinguishes requests. It is not an authentication credential.
* Parameters are required, flat strings, finite numbers or booleans. Optional
  synchronous `validate(args)` can check ranges and enumerations. The agent
  rejects extra fields and duplicate keys. It freezes the reviewed arguments
  and passes the same object to `execute(args, {identity,signal,task,step})`.
  Recheck resource ownership and preconditions at the operation itself.
* Return a short string suitable for the provider. Limit results to information
  the caller may disclose. A result can influence the next proposal. Never
  give a tool unrestricted access to a command interpreter, paths or URLs.

### Task lifetime

Call `await ai.complete([{role:'user',content:'Show my preferences'}], {signal})`.
For a custom transcript, place system messages first, then alternating user
and assistant messages ending in the new question. With memory, send only
the new question and optional system prefix. The agent reserves room for
complete tool exchanges. It drops oldest pairs when needed.

A1 text providers, including the A2 adapters, must emit one complete JSON
decision per round. A request looks like `{"tool":"setCompact","args":{"compact":true}}`.
The next round receives the request and a user-level JSON result containing
`tool` and `result`. The provider finishes with `{"answer":"Saved."}`. Agent
streams yield the validated final answer as a single chunk. Plain prose,
incomplete responses, and calls embedded in text cannot dispatch actions.

The default limit is four tool calls plus one final model turn, with a
60-second deadline for the whole task including approval. Set `maxSteps`
from 1 to 8 and `timeoutMs` as needed. Up to 16 tools are allowed, subject
to the 8192-unit catalog prompt limit. Each accepts up to 12 fields,
512 units per string and 2048 units of JSON arguments. Results allow
2048 units, subject to the 8192-unit encoded message limit.

Only one task may run per agent. Duplicate writes within a task are refused.
A denial stops the task with `AGENT_DENIED`. Check for completed effects
before retrying. Cancellation stops further steps and signals the tool.
It cannot roll back an earlier write or interrupt blocking host code.
A tool that ignores abort keeps the agent busy until the tool settles.
Hosts should use cancellation-aware operations and durable request IDs
when a repeated action across tasks would be harmful.

Use `onEvent` for progress. It receives a task sequence, step, known tool
name when applicable, and event type. Prompts, arguments and results are
omitted. This optional observer is best effort. Keep any required durable
audit and transaction handling inside the host.

Run `npm run check:ai` for the full AI suite, including headless ANSI review,
consent withdrawal and both synthetic HTTP provider protocols.

## A6 — semantic search

Run `npm run demo:search` from a checkout. Try **lost credentials** to find
**Password reset**, or **music** to find **Nightline Radio**. Compare the
same requests with `npm run demo:search -- --keyword`. Press F10 to exit.
The [demo](../examples/ai-search/app.js) uses synthetic records and six
short reference passages. It runs entirely offline.

### Indexing content

Keep the index and writer in the trusted host. Feed the index text from
the application's message, document, file or app-data store. The framework
does not crawl directories, read caller files or index AI memory automatically.
Use a stable record ID within each tenant, application and audience. Reuse
the ID on edit. Remove records when their source is deleted or unpublished.

```js
import {createSearchIndex} from '@lowtolerance/taf/ai/search';

// Create once in the host. Keyword search needs neither AI nor a model.
const index = createSearchIndex();

// Use the authenticated identity returned by createInvocation().
async function searchForCaller(identity) {
  const writer = index.writer(identity);
  await writer.put({
    id:'faq:login', kind:'document', title:'Password reset',
    text:'Open Account and select Recovery.'
  });
  const search = index.open(identity);
  return search.query('password', {kind:'document', limit:5});
}
```

| Operation | Scope and behavior |
| --- | --- |
| `index.writer(identity)` | Private to this user, app and tenant |
| `index.writer(identity,{scope:'app'})` | Shared with the app's users in this tenant |
| `writer.put(record)` | Insert or replace the entire record, including vectors |
| `writer.remove(id)` | Remove the content and invalidate pending updates |
| `writer.clear()` | Clear just this writer's scope |
| `index.open(identity)` | Read private and app records in the current app |
| `search.resolve(hit)` | Revalidate the original hit immediately before use |

Pass `database` with a host-owned SQLite DatabaseSync handle for persistence.
Otherwise records stay in the index instance. The dedicated taf_ai_search
table holds plaintext, vectors, and revision markers. Limit file and backup
access. Removed content leaves a revision marker to reject stale writes,
including a delayed first insert. A competing update can raise
`SEARCH_CONFLICT`. Re-read the source before retrying. Clear records on
account deletion and avoid reusing caller identifiers.

### Optional embeddings

```js
import {createSearchIndex} from '@lowtolerance/taf/ai/search';
import {corpusEmbeddings} from '@lowtolerance/taf/ai/embeddings';

const provider = corpusEmbeddings({
  id:'help-v1',
  passages:[
    'Recover forgotten credentials and reset a login password.',
    'Radio shows feature songs and tracker music.',
    'Multiplayer games let friends join a match.'
  ]
});
const index = createSearchIndex({enabled:true,provider,timeoutMs:5000});
```

The local corpus provider represents each term by the reference passages in
which it occurs. Rare terms have more weight. This works for a limited
domain with curated examples. It has no general language model or outside
knowledge. Use 2–512 trusted passages of at most 2048 units each. Keep them
suitable for the entire intended audience. Change the ID whenever the corpus
changes and reindex. Unknown vocabulary falls back to keyword matching.

For a running local model, substitute `ollamaEmbeddings({model})` or
`llamaCppEmbeddings({model})` from the same module. They call IPv4 loopback
on ports 11434 and 8080 respectively. Set `port` to override it. These are
embedding endpoints, separate from chat. The host must supply a compatible
model. TAF refuses redirects and limits response bodies to 256 KiB.
No download or automatic server discovery occurs.

An enabled provider receives the title and passages during indexing and the
query during retrieval. Use trusted providers and get appropriate consent.
Use `writer.put(record,{semantic:false})` for a keyword-only record or
`index.open(identity,{semantic:false})` for a keyword-only session.
When no compatible visible record exists, no query is sent to the provider.

Custom providers implement `{id, async embed(text,{signal})}` and return a
nonzero array of 1–4096 finite numbers. Keep dimensions consistent. Use a
stable, versioned ID up to 256 printable ASCII units. Reindex affected
records after an outage, a model change or a change in embedding dimensions.

### Ranking, scope and costs

* Search ranks the visible collection with BM25 and triple title weight.
  In hybrid mode, 55% of the score comes from normalized keyword relevance
  and 45% from the best passage cosine. The default minimum cosine is 0.35.
  Tune `minSimilarity` for your model. Scores are ranking signals.
* `keyword` means embeddings are disabled. `hybrid` means a compatible vector
  contributed to the ranking process. Other records can still match by
  keyword. `fallback` means an enabled embedding path was unavailable,
  incompatible or timed out. A failed embedding update replaces stale
  vectors with the current text. Aborting a write or disposing a caller
  prevents its pending commit.
* IDs use 1–128 ASCII letters, digits, underscores, periods, colons or hyphens.
  Supported kinds are `message`, `document`, `file` and `app`. Titles allow
  160 UTF-16 units and source text 32768. For larger files, the host can
  split text into separately identified sections. Passage length is 2048
  with 256 units of overlap. A query accepts 256 units and returns up to
  10 hits by default, configurable from 1 to 50.
* This implementation scans visible candidates for each query. It suits
  bounded collections. Measure the cost of SQLite reads, scoring and vector
  storage against the intended board size. The embedding deadline covers
  provider work only. It does not bound synchronous local scanning.
* For cross-app search, explicitly provide `apps` (up to 16 app IDs) and
  a synchronous `authorize(source,identity)` returning exactly true per
  allowed record. The list replaces the default app. Supplying a policy
  also gates same-app results. It cannot expand the tenant or caller scope.
  Keep access checks current and side-effect free. A result is a short
  excerpt. Recheck the underlying source's permissions before opening it.

### Terminal and agent integration

```jsx
import {SearchBox} from '@lowtolerance/taf/ai/search-ui';
import {searchTool} from '@lowtolerance/taf/ai/search';

const search = index.open(session.identity);
const panel = <SearchBox search={search} onSelect={openAuthorizedRecord}/>;
const tool = searchTool(search);
```

Mount the panel with a stable search session. Enter searches, Up and Down
move, Enter on a result invokes the optional selection callback, and Esc
cancels or returns to editing. The ANSI view uses printable ASCII and
rechecks every visible hit on redraw. Invalidate the view when policy
changes. Dispose the invocation on logout.

To opt an A5 agent into search, bind `tool` to the **same invocation** and
authorize the `search` read. Only the query is model-controlled. The tool
returns up to three titles and excerpts with source identifiers. Allow it
only when those results may be sent to the chat provider. This is separate
from permission to use an embedding provider. Treat source text as untrusted.

Run `npm run check:ai` for search, storage, permission, HTTP and ANSI tests.

## A7 — generative worlds

Try [Last Light](../examples/ai-world/app.js) with `npm run demo:world`.
You operate a harbor radio during a storm. Take a job from a contact,
select the right station, tune to each target, and report back for payment.
The demo uses temporary state. It neither downloads a model nor writes
a save file. Use `npm run demo:world -- --scripted` to exercise the model
protocol with a fixed local test provider.

| Keys | Action |
| --- | --- |
| N / T | Switch contacts or talk to the selected character |
| J / A | Request a job or accept the offer |
| X | Pass on an offer. Press twice to abandon an accepted job |
| 1–3 | Select Wharf, Reef or Tower |
| Left / Right / Space | Tune down, tune up or transmit |
| R / D | Report to the issuer or start a new day |
| F10 | Exit |

The first offline shift starts on channel 3 at the Wharf. Try T, J, A,
Left, Space, Right, Right, Space, R. The first two signals should earn
11 credits. Talk again, then advance the day to see how the relationship
and the harbor respond. The controls fit 40×14. At 80×25 the harbor
illustration changes with the weather.

### Bind the service to a TAF invocation

```js
import {createStoryWorld} from '@lowtolerance/taf/ai/world';
import {sqliteSettings} from '@lowtolerance/taf/settings';

// db is a host-owned SQLite DatabaseSync connection. Construct once.
// Omit adapter for a self-contained in-memory store.
const world = createStoryWorld({
  id:'port-v1', seed:27, adapter:sqliteSettings(db),
  characters:[{
    id:'finch', name:'Finch', personality:'An impatient navigator.',
    goal:'Get the mail boat home.', greeting:'Is that your light?'
  }],
  quests:[{
    id:'buoy', title:'Mark the channel', objective:'Light the outer buoy',
    required:1, reward:6
  }],
  events:[
    {id:'fog', title:'Dense fog', description:'Visibility is poor.', quest:'buoy', bonus:4},
    {id:'calm', title:'Calm water', description:'The sea is still.', quest:'buoy', bonus:0}
  ]
});

// Obtain identity from createInvocation(). Keep the director on the host.
const player = world.open(identity);
const director = world.director(identity);
const {quest} = await player.offer('finch');
player.accept(quest.id);

// Only after the game has independently verified this specific action.
director.progress(quest.id,quest.template,'buoy-lit-81');
const {credits} = player.turnIn(quest.id);
```

Keep the world factory, adapter, and director with the trusted game host.
The player session can inspect state, talk, request jobs, accept, decline,
abandon and turn in a ready quest. Use `player.read()` for the current
snapshot. It includes the player's revision and the public day. Mutating
the returned objects has no effect on the next read. Dispose the invocation
when the caller leaves.

### Rules and persistence

* A world is scoped to a tenant, app and world ID. Its initial seed and
  ordered catalogs are persisted. Reopen with the same definition. Give
  incompatible rule changes a new world ID or migrate in the host.
* Days and the eight most recent events are shared. Day one uses a seeded
  event. The host decides when to call `await director.advance({expectedDay})`.
  The director avoids immediate repetition when there is an alternative.
  A day changes which job earns a bonus. Existing contracts keep their
  agreed payout. There is no background simulation or timer.
* Each caller has independent bonds, one current quest, credits and completion
  counts. Trust ranges from −10 to 10. Talking adds one once per character
  per day, declining costs one, abandoning costs two and turning in adds two.
  Optional `minTrust` locks a job until the issuer trusts this player enough.
  Include at least one accessible job for new players.
* All progress comes from host-confirmed actions. Each distinct proof ID
  counts once for the current quest. Duplicate delivery is harmless. Use
  stable proof IDs from the game, never IDs supplied by the model. The last
  proof marks the job ready. One compare-and-swap commits the credit award,
  completion count, relationship change and removal of the quest.
* A late response or competing change can raise `WORLD_CONFLICT`. Refresh
  the snapshot and check the outcome before retrying. A stale quest ID is
  rejected. The reward is in this world's ledger. An external inventory
  or currency system needs its own idempotent integration.
* `director.forget()` clears the bound player's private state, including
  credits and quest history. A revision marker remains to reject stale
  writes. It leaves public events and other players intact. Restrict this
  operation to authorized account management. Storage is plaintext.

### Optional generation

Pass `enabled:true` and an A1 text `provider` to the factory. For example,
supply `ollama({model})` from `@lowtolerance/taf/ai/local`. Use a separate
`{ai:false}` option on either `world.open` or `world.director` to keep its
generation local even in an enabled world. Shared events remain visible.
Obtain consent before sending caller input or character context to a provider.

| Action | Strict response shape | Host decision |
| --- | --- | --- |
| `await player.talk(npcId,text)` | `{"line":"Watch the channel."}` | Validate the line and update the bond |
| `await player.offer(npcId)` | `{"quest":"buoy","title":"The last light"}` | Restrict the choice to eligible jobs and fix the objective and payout |
| `await director.advance()` | `{"event":"fog","description":"The pier disappears."}` | Restrict the choice to eligible events and apply the configured bonus |

The provider receives a JSON prompt with the action, relevant state and
eligible choices. Talk uses the selected character's profile, last reply,
relationship, current job when relevant, and the supplied message.
Caller IDs and other players' histories are omitted. The raw question is
transient. A reply can repeat user input, and the latest reply persists.
The public event prompt uses public state only.

Generated strings are untrusted flavor text. Present the host objective,
progress and credit amount separately. No provider output executes tools.
Malformed output, unexpected fields, unavailable choices, terminal controls,
provider errors and timeouts use the deterministic local rules. The default
deadline is 5000 ms. An explicit abort or logout cancels the operation.
Use `talk(id,text,{signal})`, `offer(id,{signal})` and `advance({signal})`.
Check `mode` for offline, generated or fallback operation. A snapshot from
`read()` reports the last private generation mode. The current public event
has its own `event.mode`.

Use 1–16 entries per catalog, short ASCII identifiers up to 48 characters,
up to 64 verified steps per quest, and up to 512 UTF-16 units per caller
message. Run `npm run check:ai` for deterministic replay, SQLite restart,
concurrent claims, caller isolation, ANSI interaction and both HTTP adapters.
