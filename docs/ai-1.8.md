# Experimental AI in TAF 1.8

A1 provides a per-session service, A2 adds two local HTTP adapters and A3
provides JSX components. A4 adds opt-in memory. A5 adds a separate agent service.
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
