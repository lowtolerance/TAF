# Experimental AI in TAF 1.8

A1 provides a per-session service, A2 adds two local HTTP adapters and A3
provides JSX components. Nothing is installed or started by importing TAF.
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
can also be composed separately. No disk history or tool execution is included.

Run `node --test test/ai.test.mjs` for synthetic loopback and headless UI checks.
