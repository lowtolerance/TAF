# Experimental AI in TAF 1.8

A1 provides a per-session service, A2 adds two local HTTP adapters and A3
provides JSX components. A4 adds opt-in memory. A5 adds a separate agent service.
A6 adds search with optional semantic ranking. A7 adds persistent story worlds.
A8 adds optional dictation and readback to keyboard conversations.
A9 inspects reviewed images, documents and TAF screen regions.
A10 adds developer help to Studio and the CLI.
A11 coordinates background jobs, scheduled tasks and cooperating agents.
A12 adds [Daybreak](ai-board.md), a caller-scoped board guide with local search,
reviewed explanations and host-controlled navigation.
A13 adds [source comparisons](ai-board.md#compare-sources) with local evidence,
optional model explanations and keyboard navigation back to the originals.
A14 adds [Ask Daybreak](ai-board.md#ask-daybreak). Questions find local
matches first. Sending a reviewed question to a model requires separate
host and caller approval in the panel.
R1 carries that review behavior into Lookout and rechecks search hits during
agent tasks. Passing a disabled service a lazy provider getter leaves the
getter untouched. To defer construction, pass the getter itself or create
the provider only when enabled. An expression evaluated by the host before
the call still runs.

R3 adds [Studio SDK checks and runtime profiles](integration-1.8-r3.md)
for the seven demos. The core, UI and web defaults stay free of AI modules.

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

R2 shares one stream reader across the local text and vision adapters.
Ollama must send `done:true` and llama.cpp must send `[DONE]`. An explicit
`length` finish reason makes even a complete-looking answer or tool request
partial. The text adapter reports `AI_TRUNCATED` for this case,
`AI_INCOMPLETE` for an empty or unterminated reply and `AI_STOPPED` for
other unsupported stop reasons. Vision errors stay generic. Both readers
require valid UTF-8, at most 1 MiB including framing and at most 65,536
UTF-16 units per record. Treat streamed fragments as provisional until
iteration finishes successfully. Use `complete` before acting on a reply.

For a custom trusted provider, supply an async generator accepting
`(messages, {signal})` that yields text and stops work on abort.
Use `await ai.complete([{role:'user',content:'Hello'}])` or iterate
`ai.stream(messages, {signal})`. Disabled calls return "AI is off.".
The API accepts 1–32 messages and limits each message and the total reply
to 8192 UTF-16 units. Handle errors and treat raw replies as untrusted text.

Assistant sends on Enter and cancels on Escape. It sends up to seven
previous completed exchanges plus the current question. Cancelled and failed
turns are discarded. Assistant and VoiceAssistant wrap words to the terminal
width. Page Up and Page Down move through long exchanges without changing
the draft. Assistant removes interrupted text from the transcript and
reports the interruption. Conversation displays the tail using printable ASCII,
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

R1 retains a private, per-turn check on each excerpt included in a tool
result. The agent rechecks the tool grant and each original hit before the
next model call, before dispatching another tool (including after approval),
before releasing an answer and before saving the completed turn. If an
item was deleted, replaced or denied, the task fails with `AGENT_DENIED`.
Editing or reinserting the same ID also invalidates the old hit. Start a
fresh lookup. Never automatically retry a write.

Use the search tool and agent from the same installed runtime. Authorization
callbacks must be synchronous and safe to call repeatedly. Use committed
records and keep the search index current with the authoritative source.
A host tool should check its own permissions at the point of an asynchronous
effect. No service can recall text already displayed or sent, undo an earlier
effect, or remove previously committed history on a later grant change.
A4 remains optional. Clear retained history separately when required.
A custom memory adapter doing additional reads should invoke the optional
`beforeSave` check immediately before writing the completed turn.

SQLite `clear()` verifies the update count across live records, reserved
slots and deletion markers. It reports the number of live records removed.
A partial clear rolls back with `SEARCH_CONFLICT`. An ignored first
reservation also fails before an embedding request starts.

Run `npm run check:ai` for search, storage, permission, HTTP and ANSI tests.
For the R1 caller, storage and review cases alone, use
`node --test "test/ai-r1-*.test.mjs" "test/ai-search-store.test.mjs" "test/ai-vision*.test.mjs"`.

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

## A8 — voice

[Channel 8](../examples/ai-voice/app.js) puts you on the radio with Iva
from Last Light. Ask for a weather report and her position. Try two
flashes from the lamp, then guide the ferry home.

| Command | Input and output |
| --- | --- |
| `npm run demo:voice` | Keyboard and captions, offline story |
| `npm run demo:voice -- --scripted` | F2 inserts a sample draft, no sound or microphone |
| `npm run demo:voice -- --desktop` | Opt in to the local Windows or Linux desktop bindings |
| `npm run demo:voice -- --desktop --ollama MODEL` | Also send confirmed text to an installed Ollama model on loopback |

The desktop option uses **the computer running Node**. Use it only from
a local interactive terminal you control. For remote BBS, SSH or Telnet
callers, keep the text path and supply each caller's own consented audio
bindings if available. Never attach the board's microphone or speakers
to a remote session. No new terminal escape codes or audio transport are
required. An ordinary SSH client still uses keyboard and captions.

| Key | Action |
| --- | --- |
| F2 with an empty draft | Listen once, then review the transcript in the input field |
| Home, End, arrows or Backspace | Inspect or change the draft |
| Enter | Send the edited text |
| F3 | Read the last completed reply aloud once |
| F4 when offered | Ask the host's local reply handler once using the unchanged draft |
| Page Up, Page Down | Read earlier or later captions without changing the draft |
| Esc | Cancel the current operation, or clear an idle draft |
| F10 | Leave the demo |

The view fits 40×14 in ANSI 16. Non-ASCII input becomes a visible question
mark for review before sending. Reply captions remain available during audio
failures. There is no automatic recording, continuous listening or autoplay.
The story uses a short local conversation unless you explicitly select a
model. Microphone and readback grants are independent of model access.

### Bind one conversation per caller

```js
import {createVoice} from '@lowtolerance/taf/ai/voice';
import {VoiceAssistant} from '@lowtolerance/taf/ai/voice-ui';
import {createElement as h} from '@lowtolerance/taf/ui';

// Run once for a trusted createInvocation identity. Keep the controller
// with the host. Supply only the callbacks the caller has authorized.
function conversation(identity,bindings,ai) {
  const permission = new AbortController();
  const voice = createVoice({
    enabled:true,identity,grant:permission.signal,
    recognize:bindings.recognize,speak:bindings.speak
  });
  return {
    render:()=>h(VoiceAssistant,{
      voice,ai,speaker:'Harbor',
      reply:messages=>/weather/i.test(messages.at(-1).content)
        ? 'Visibility is poor.' : 'Ask for the weather.'
    }),
    revokeAudio:()=>permission.abort()
  };
}
```

Use `createVoice({identity})` for a keyboard-only caller. Mount a separate
view or pass a distinct handle for every caller. Replacing the handle clears
drafts and captions. Dispose the invocation on logout. Revoking audio
stops listening or speaking while leaving the text session usable. The
`canListen` and `canSpeak` flags describe granted bindings. Hardware or
language support can still fail when used.

The component uses the supplied A1 service when available. Otherwise it
calls `reply(messages,{signal})`, which returns text or a promise for text.
It keeps seven completed exchanges in the view and passes only the current
question to an A1 service with its own A4 memory. Failed requests keep the
draft for editing. Voice input never confirms tools or special commands.
Use a conversational provider with no privileged actions. Raw audio and
drafts are never placed in A4 by this component. Confirmed text and replies
can be retained by a configured provider, memory store, host, or session
recording. Obtain consent before enabling any of those paths.

When both `ai` and a trusted local `reply` handler are available, a provider
failure such as a truncated stream can offer F4. Enter still retries the
model. Editing or cancelling dismisses the offer. F4 sends only that draft
to the handler. The exchange stays in the captions and out of A4 memory
and subsequent model requests. Agent sessions, cancellation, failed memory
commits and unsupported stop reasons do not offer this recovery path.

### Providers

A trusted `recognize({signal})` returns a promise for one final string.
A trusted `speak(text,{signal})` resolves after playback. These are also
usable without a view through `await voice.listen({signal})` and
`await voice.speak(text,{signal})`. The session accepts a single audio
operation at a time. Transcripts have a 512 UTF-16 unit limit and speech
has an 8192-unit limit. Both require nonblank single-line text without
terminal controls. The default deadline is 30 seconds. Respect the signal
inside providers to stop acquisition, requests and playback. TAF can
discard late results but cannot force an uncooperative callback to stop.

* `windowsVoice()` from `@lowtolerance/taf/ai/voice-windows` uses Windows
  PowerShell and installed System.Speech engines. Default input is dictation.
  Supply `phrases` for a grammar of 1–128 short phrases. Optional `capture`
  and `play` callbacks replace default devices with in-memory WAV input
  (up to 1 MiB) and output (up to 8 MiB).
* `linuxVoice()` from `@lowtolerance/taf/ai/voice-linux` requires FFmpeg with
  ALSA and Flite. English speech synthesis works without a model server.
  F2 records five seconds from the default device (configurable from 1 to
  30) and submits the WAV to whisper.cpp on port 8081. Start the server
  separately with your own model or omit the recognition binding. Optional
  `capture` and `play` callbacks replace device access.
* `browserVoice()` from `@lowtolerance/taf/ai/voice-browser` uses Web Speech
  in a visible page. Call from user gestures. The default requires local
  recognition support and an installed language pack. Only after separate
  consent may a host set `allowRemoteRecognition:true`, which permits the
  browser to send audio to its speech service. Synthesis selects a local
  voice for the requested language (default en-US). Dedicate the page's
  speech queue to the session. If another app queues speech while TAF
  speaks, the current line can finish to avoid cancelling unrelated speech.
* `whisper({capture,port:8081})` and `localSpeech({play,model,voice,port:8880})`
  from `@lowtolerance/taf/ai/voice-local` return separate recognize and speak
  functions. They use numeric IPv4 loopback, refuse redirects, strip WAV
  metadata and never download models. The first posts a file to `/inference`
  and expects JSON text. The second requests a WAV from `/v1/audio/speech`.
  Supply `capture({signal})` returning 16 kHz mono 16-bit PCM WAV bytes
  (up to 30 seconds, 1 MiB) and `play(bytes,{signal})` accepting mono or
  stereo 8–48 kHz 16-bit PCM WAV bytes (up to 8 MiB). Trust and configure
  the local servers separately, including any upstream routing or logs.

Run `npm run check:ai` for the offline UI, lifecycle, synthetic browser
events and loopback fixtures. Native tests use generated speech in memory
and report skipped platform features. They never open a physical device.

## A9 — multimodal intelligence

[Lookout](../examples/ai-vision/app.js) inspects a lighthouse image, a
harbor bulletin and two frames drawn by Last Light. Run `npm run demo:vision`
in a terminal at least 40×14. Everything in the initial tour works with AI
off. The terminal uses ANSI 16 colors and plain keyboard input.

| Key | Behavior |
| --- | --- |
| F2 | Choose the next source |
| Type a question, then press Enter | Refresh the local review. Try `relief ferry` in the evening log |
| Page Up, Page Down | Inspect more evidence or read a longer reply |
| F3 | Begin a fresh confirmation from the first page when a provider is enabled |
| Y or N | Send once from the last review page, or cancel from any page |
| Esc | Cancel pending work or clear an idle question |
| F10 | Quit Lookout |

Use Page Down until the final page offers **Y Send**. Pasted text,
modified keys and repeated keys cannot confirm a request. Resizing
disarms confirmation while keeping the draft. Review again with F3.
After editing the question or a failed read, refresh with Enter first.

The default tour reads no user files. Optional command-line arguments
let a local operator supply up to eight attachments. Use trusted inputs.
Keep file selection and native processes on the host. Never pass a remote
caller's path, arbitrary upload or a model-supplied filename to the demo.

| Command | Source |
| --- | --- |
| `npm run demo:vision -- --png image.png` | Static 8-bit PNG |
| `npm run demo:vision -- --doc notes.md` | UTF-8 text or Markdown |
| `npm run demo:vision -- --pdf report.pdf` | PDF text layer read by Poppler's `pdftotext` |
| `npm run demo:vision -- --ocr sign.png` | Image and English text read by Tesseract |
| `npm run demo:vision -- --scripted` | Fixed test replies for the built-in sample, with no model server |
| `npm run demo:vision -- --ollama MODEL` | An installed vision model on loopback port 11434 |
| `npm run demo:vision -- --llama MODEL` | A configured llama.cpp vision server on loopback port 8080 |

An attachment and a provider can be selected together. The separate send
step still applies. The scripted lighthouse description is a fixture. The
offline image analysis measures pixels and never guesses what an object is.

For PDF and OCR, put the respective tool on the host process's `PATH`.
The PDF helper streams bytes through standard input. On Windows, check
`pdftotext -v` if extraction fails. The Xpdf 4.00 executable bundled with
some Git for Windows installations requires a filename. Put Poppler's
binary directory first for the demo process. For OCR, check that
`tesseract --list-langs` includes `eng`. Neither tool is required for the
built-in samples, PNG previews, plain documents or screen inspection.

### Inspect one caller's data

```js
import {createVision} from '@lowtolerance/taf/ai/vision';
import {ollamaVision} from '@lowtolerance/taf/ai/vision-local';

// identity comes from createInvocation. Keep this handle on the trusted host.
function openInspector(identity,model) {
  const grant = new AbortController();
  const session = createVision({
    identity,grant:grant.signal,
    ...(model && {enabled:true,provider:ollamaVision({model})})
  });
  return {session,withdraw:()=>grant.abort()};
}

const {session,withdraw} = openInspector(identity,model);
const read = () => ({
  kind:'document',text:'# Night service\nThe relief ferry leaves at 21:40.'
});
const review = session.inspect(read(),'When does the ferry leave?');

// Show the review first. Consent must come from the caller for this exact review.
if (session.available && await askCaller(review)) {
  const result = await session.explain(review,{confirm:true,read});
  showAnswer(result);
}
session.discard();
```

For a keyboard UI, import `VisionPanel` from `@lowtolerance/taf/ai/vision-ui`.
Mount `<VisionPanel session={session} items={items} />` with a stable list of
1–32 entries such as `{label:'Bulletin',read:()=>({kind:'document',text})}`.
The synchronous read function must be repeatable. Recheck access on
each read. The panel reads on selection and refresh, just before sending
and again before displaying a result. It checks the exact prompt and any
normalized image bytes. A changed or unavailable source requires a fresh
review. Custom views can supply `read` to `explain` for the same behavior.
Without it, the service has only the original snapshot and the host grant.
Replace the list or session when changing callers or sources. Dispose the invocation
on logout. An explicit grant withdrawal ends inspection and clears the panel.

`inspect` takes a detached snapshot. It never calls a model. Only the most
recent review on the same session can be confirmed. A new inspection,
`discard()`, panel unmount, grant withdrawal or logout cancels pending work.
A request already received by a provider cannot be recalled. The service
keeps no conversation history, writes no files and never executes tools.
The host must independently authorize the data and protect its own logs,
screen recordings, model server and native processes.

### Sources and limits

* **Images.** Pass `{kind:'image',image}` with PNG bytes or
  `{width,height,rgba}` packed as a Uint8Array. Optional `text` adds OCR
  or accompanying text. The local review reports dimensions, brightness,
  color distribution and a thumbnail up to 36×8 cells. CP437 half blocks
  show two samples per cell. A confirmed image
  request includes **the full visible image**, even details too small to
  see in that thumbnail. Inspect the original before approving. PNG metadata
  is discarded and alpha is composited onto black. Inputs are limited to
  1,048,576 pixels, 4096 per axis and 5 MiB per PNG. The decoder accepts
  static non-interlaced 8-bit grayscale, grayscale with alpha, indexed,
  RGB and RGBA PNGs. Use `inspectImage` from `@lowtolerance/taf/ai/vision-image`
  for standalone analysis or to obtain the normalized RGB PNG.
* **Documents.** Host-supplied plain text or Markdown can contain up to
  65,536 UTF-16 units. Each local review counts words, lines and headings
  and selects up to eight excerpts, each up to 300 units plus ellipses.
  L1 means line one. Up to 16 distinct query terms rank matches. If there
  is no literal match, review the sample before deciding whether to send.
  The original file and path are excluded. `extractPDF` and `readImageText`
  from `@lowtolerance/taf/ai/vision-extract` are opt-in Node helpers. PDF
  input is capped at 8 MiB and the first 16 pages by default, configurable
  via `maxPages` from 1 to 32. Both helpers take an optional signal and a
  15-second default deadline. They require separately installed utilities.
  These process limits do not sandbox a native file parser.
* **Screens.** Pass `{kind:'screen',frame,region,redact,previous}` using a
  TAF Screen or snapshot. The required region and up to 64 optional redactions
  use zero-based `{x,y,width,height}` coordinates in the original grid.
  R1 means the first original row. A visible cursor in the selected area
  is reported when supplied. Pass a same-size previous snapshot to flag
  changed text rows with an asterisk. Neither previous text nor a raw
  screenshot is sent. Frames are limited to 512×256. Mask passwords,
  personal information and repeated sensitive fields **before** review.
  TAF does not know which arbitrary cells are private. No system desktop
  capture, continuous monitoring or input injection occurs.

### Model boundary

The optional Node adapters `ollamaVision` and `llamaCppVision` use fixed
IPv4 loopback and refuse redirects. They never install models or route to
a cloud endpoint. Check your server's own configuration and retention policy.
A custom provider takes `(messages,{signal,image})` and yields text chunks.
The user message contains the question, source kind, summary and reviewed
evidence. Only image turns receive the additional normalized PNG bytes.

The expected reply is a single JSON object, for example
`{"answer":"The relief ferry leaves at 21:40.","refs":["L2"]}`.
References must exist in the reviewed evidence or use `IMG` for the
image. Lookout, Copilot and Daybreak reject duplicate references, mismatched
inline labels, control characters and recognizable links. Reference checks
establish that a source exists. Verify the model's
interpretation against that source. Invalid replies, missing references,
network errors and timeouts return local analysis with mode `fallback`.
Explicit cancellation rejects the request. Default model deadline is
15 seconds. Questions are limited to 512 UTF-16 units and answers to 2048.
The panel shows non-ASCII evidence as code points on legacy terminals.

Run `npm run check:ai` to test the parser, extractors, model protocols,
caller isolation, revocation, redaction, keyboard controls and ANSI layouts.

## A10 — TAF Copilot

Press **F4** in Studio's Files tab or editor for a local review of the
selected file or unsaved buffer. A diagnostic jump also supplies its current
TAF code until the next edit. Scroll with the arrows or Page Up and Page
Down. Esc returns to the same buffer. This review never runs a build,
executes the source, calls a model or saves an edit.

Use the SDK command in an installed project, or substitute
`node src/dev/cli.js` for `taf` in a framework checkout.

```sh
taf copilot --demo
taf copilot --ask "How do I use Button?"
taf copilot src/app.jsx --diagnostic TAF_COMPILE --json
taf copilot src/app.jsx --runtime ./node_modules/@lowtolerance/taf --json
taf copilot src/app.jsx --capture report.json --interactive
```

The first example proposes changing a misspelled import from `Buton` to
`Button`. The analyzer checks simple one-line named imports in the import
preamble against installed public exports. It only proposes an edit for an
unambiguous one-character correction or adjacent transposition. Check
aliases and uses elsewhere in the file. Run the compiler after reviewing any change. Component questions use the installed prop
catalog. Diagnostic codes use SDK repair hints.

Supply an existing `taf capture --debug --json` report or a failed replay
report with `--capture`. Copilot uses measurements including frame misses,
queue overflows, deferred output, incomplete cleanup and narrow layouts.
It does not inspect recorded keystrokes, the screen transcript or event
contents. Only run capture on a trusted app. The Copilot command reads
explicit regular files as UTF-8, with a maximum of 65,536 source code units
and 4 MiB of JSON. Local output can contain the original import line.
Review it before sharing. An empty findings array means no local rule fired.

### Optional model review

```sh
taf copilot src/app.jsx --interactive --ollama MODEL --ask "Explain Button"
taf copilot src/app.jsx --interactive --llama MODEL --lines 3-5
```

Use a model already served on the host's loopback interface. Enter runs
another local analysis. **F3** shows the proposed request. Inspect the
question, summary and numbered excerpts, then use **Y** on the last page
to send once. N or Esc cancels. Resizing cancels an open confirmation.
Esc also cancels a waiting request. Esc from the results exits.

By default only the question and local findings are eligible for model
review. File paths, raw diagnostics, capture contents, proposed diffs and
source lines are excluded. To include code, explicitly select 1–8 lines
with `--lines FIRST-LAST`. Each must fit in 300 UTF-16 units including
its line label. The A9 review ranks the combined evidence by the question
and includes at most eight excerpts. Check the actual selection before
sending. Remove secrets from selected text and from the question.
References such as L2 name evidence rows. Source labels name file lines.

The adapter requests a short cited explanation. Unavailable models,
invalid references and extra action fields leave the offline findings in
place. No generated answer is executed or applied. A local server controls
its own storage and routing.

### Developer API

```js
import {analyzeProject,previewFix,createCopilot,resolveProjectSDK} from '@lowtolerance/taf/ai/copilot';

const sdk = resolveProjectSDK(process.cwd());
const findings = analyzeProject({source,sdk,diagnostic:'TAF_COMPILE',capture});
const suggestion = findings.find(f => f.fix);
if (suggestion) showDiff(source,previewFix(source,suggestion));

const assistant = createCopilot({identity,enabled:true,provider});
try {
  const {review} = assistant.inspect({source,sdk,question:'Explain Button'});
  if (await confirmReview(review)) {
    showAnswer(await assistant.explain(review,{confirm:true}));
  }
} finally { assistant.discard(); }
```

`previewFix` returns a new string only after rechecking the proposed line
and correction against the current source. It preserves original line
endings. Use the invocation identity and lifecycle described under A9.
Changing the review, disposing the invocation or withdrawing its grant
cancels outstanding work. Copilot ships with the development SDK. Generated
runtime packages, including the full profile, omit the assistant and its
development catalogs.

## A11 — AI orchestration

Try `npm run demo:orchestration` in the checkout. **Night Shift** is an
ANSI 16 dispatch desk with three synthetic ferry routes. Select a route
with **1**, **2** or **3**. **Enter** starts work now, **S** schedules it
in three seconds, **X** cancels the selected job, and **Q** closes the
desk. Switch routes while reports arrive. The clock and dock workers run
in parallel. The desk waits for both and combines the results.

The default demo uses local functions. To send the synthetic dispatches to
a running local model, use `npm run demo:orchestration -- --ollama MODEL`
or `--llama MODEL`. Those switches bind three independent A5 agents without
tools. Each receives the request and only its direct dependencies. No
booking, notification or file write takes place.

### Schedule a background job

```js
import {createInvocation} from '@lowtolerance/taf/host';
import {createOrchestrator} from '@lowtolerance/taf/ai/orchestration';

const host = createInvocation({tenant:'demo',user:'keeper',app:'ferry',generation:1});
const desk = createOrchestrator({
  identity:host.identity, concurrency:2,
  workers:[
    {id:'clock',run:async ()=>'21:40'},
    {id:'dock',run:async ()=>'Pier 3'},
    {id:'desk',run:({input,results})=>[input,results.time,results.pier].join(' / ')}
  ]
});
try {
  const job = desk.submit({
    input:'Cove', delayMs:100,
    steps:[
      {id:'time',worker:'clock'},
      {id:'pier',worker:'dock'},
      {id:'report',worker:'desk',needs:['time','pier']}
    ]
  });
  // Other UI work can continue here. job.cancel() stops just this job.
  const final = await job.done;
  if (final.status==='succeeded') console.log(final.steps[2].output);
} finally {
  desk.dispose();
  host.dispose();
}
```

Use a host-authenticated invocation per caller. Keep worker bindings and
plans in trusted application code. Treat the input and every output as
untrusted data. Pass only data each recipient may see. The input is
delivered to every step. The service never interprets worker output as a
plan, executable command or permission. A host callback can have its own
side effects and must enforce authorization at the point of use.

To enable A5, set `enabled:true` on the orchestrator and supply a separate
`agent` plus `instructions` on each applicable worker. Construct each agent
with `createAgent({enabled:true,identity:host.identity,provider})`. The
orchestrator checks the invocation signal and serializes calls per binding.
Dedicate each agent to one worker and one desk. Avoid shared memory between
independent tasks. A5 retains its authorization and approval checks on every
run, including scheduled writes. With AI off, only the worker's `run`
function is used. Failures end the job without retrying a possible write.
A failed sibling cannot undo an external effect that already completed.

### Timing and limits

- Use an absolute Unix time in milliseconds with `at`, or a relative
  `delayMs`. The default is immediate. A past time is ready now.
  `repeat:{everyMs:60000,count:3}` runs three times in total. Each delay
  starts after the previous success. Each run has a fresh signal and empty
  results. The final snapshot retains only the last run. Scheduling lives
  in the host process and ends at logout, shutdown or grant withdrawal.
- The defaults are two concurrent workers, 16 outstanding jobs including
  scheduled jobs, and a 30 second deadline per run from readiness, including
  queue time. The upper bounds are 16 workers at once, 128 jobs, 32 worker
  bindings, 32 steps, 16 dependencies per step, 1,000 runs and 2,147,483,647
  milliseconds per timer. A step ID starts with an ASCII letter and uses
  up to 32 letters, digits, underscores and hyphens. A plan must be acyclic.
- Input and each output are strings up to 2,048 UTF-16 code units. An
  agent's serialized input and dependency results must fit 8,192 units.
  Worker callbacks are asynchronous in the host event loop. Move heavy
  synchronous work to a separate host worker. Observe the supplied signal
  for cancellation and release resources. A worker ignoring abort retains
  its slot until it exits.
- `onEvent` receives job number, run, status and optional step ID. Avoid
  sensitive names. Use `job.snapshot()` to read immutable progress.
  `job.done` resolves on success, failure, timeout or cancellation.
  Invalid submissions throw synchronously. Pass a job `signal`, call
  `job.cancel()`, revoke the desk's optional `grant` signal or call
  `dispose()` to stop work. Clear any results already copied to your UI on
  logout. Job handles cannot retract previously delivered data.
