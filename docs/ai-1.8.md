# Experimental AI in TAF 1.8

A1 provides a per-session service, A2 adds two local HTTP adapters and A3
provides JSX components. A4 adds opt-in memory. Nothing is installed or started by importing TAF.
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
only in the mounted Assistant. There is no tool execution.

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
