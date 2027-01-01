import {localText} from './local-stream.js';

// Fixed numeric loopback addresses. No redirects or implicit cloud fallback.
function local(ollama, {model, port = ollama ? 11434 : 8080} = {}) {
  if (typeof model !== 'string' || !model.trim()) throw new TypeError('Expected model');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid port');
  const url = 'http://127.0.0.1:' + port + (ollama ? '/api/chat' : '/v1/chat/completions');
  return async function* generate(messages, {signal}) {
    signal.throwIfAborted();
    const response = await fetch(url, {
      signal, method:'POST', redirect:'error', credentials:'omit', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model, messages, stream:true})
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error('Local AI HTTP ' + response.status);
    }
    yield* localText(response.body,ollama,signal);
  };
}

export const ollama = options => local(true, options);
export const llamaCpp = options => local(false, options);
