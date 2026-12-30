// Fixed numeric loopback addresses. No redirects or implicit cloud fallback.
function local(ollama, {model, port = ollama ? 11434 : 8080} = {}) {
  if (typeof model !== 'string' || !model.trim()) throw new TypeError('Expected model');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid port');
  const url = 'http://127.0.0.1:' + port + (ollama ? '/api/chat' : '/v1/chat/completions');
  return async function* generate(messages, {signal}) {
    const response = await fetch(url, {
      signal, method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model, messages, stream:true})
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error('Local AI HTTP ' + response.status);
    }
    let pending = '';
    function* records(chunk) {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        if (end > 65536) throw new RangeError('AI record too long');
        const line = pending.slice(0,end).trim();
        pending = pending.slice(end+1);
        if (!line || (!ollama && !line.startsWith('data:'))) continue;
        const data = ollama ? line : line.slice(5).trim();
        if (!ollama && data === '[DONE]') return true;
        let item;
        try { item = JSON.parse(data); } catch { throw new Error('Malformed AI record'); }
        const delta = ollama ? item?.message : item?.choices?.[0]?.delta;
        if (!item || item.error || (!delta && !(ollama && item.done === true)))
          throw new Error('Invalid AI response');
        if (delta?.content != null) yield delta.content;
        if (ollama && item.done === true) return true;
      }
      if (pending.length > 65536) throw new RangeError('AI record too long');
      return false;
    }
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      if (yield* records(chunk)) return;
    }
    if (!(yield* records('\n'))) throw new Error('Incomplete AI response');
  };
}

export const ollama = options => local(true, options);
export const llamaCpp = options => local(false, options);
