// Limit the decoded body, including chunked and compressed responses.
// Leaving the stream early cancels the reader.
async function readVector(response,ollama) {
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let bytes = 0, text = '';
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 256*1024) throw new RangeError('Embedding response too large');
    text += decoder.decode(chunk,{stream:true});
  }
  const body = JSON.parse(text + decoder.decode());
  const rows = ollama ? body?.embeddings : body?.data;
  if (body?.error || !Array.isArray(rows) || rows.length !== 1)
    throw new TypeError('Expected one embedding');
  const vector = ollama ? rows[0] : rows[0]?.embedding;
  if (!Array.isArray(vector) || !vector.length || vector.length > 4096 ||
      !vector.every(Number.isFinite) || !vector.some(value=>value !== 0))
    throw new TypeError('Invalid embedding vector');
  return Object.freeze(vector);
}

function local(ollama,{model,port=ollama ? 11434 : 8080}={}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Invalid port');
  const prefix = (ollama ? 'ollama:' : 'llama.cpp:') + port + ':';
  if (typeof model !== 'string' || !model.trim() || model.length + prefix.length > 256 ||
      /[^ -~]/.test(model)) throw new TypeError('Invalid embedding model');
  const url = 'http://127.0.0.1:' + port + (ollama ? '/api/embed' : '/v1/embeddings');
  return Object.freeze({
    id:prefix + model,
    async embed(input,{signal}) {
      signal.throwIfAborted();
      if (typeof input !== 'string' || input.length > 8192 || !input.trim()) throw new TypeError('Expected embedding text');
      const body = ollama ? {model,input,truncate:false} : {model,input,encoding_format:'float'};
      try {
        const response = await fetch(url,{
          method:'POST',signal,redirect:'error',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(body)
        });
        if (!response.ok || !response.body) {
          await response.body?.cancel();
          throw new Error('Embedding request failed');
        }
        const vector = await readVector(response,ollama);
        signal.throwIfAborted();
        return vector;
      } catch {
        // HTTP bodies and JSON parse errors can include caller text.
        signal.throwIfAborted();
        throw new Error('Local embedding unavailable');
      }
    }
  });
}

export const ollamaEmbeddings = options => local(true,options);
export const llamaCppEmbeddings = options => local(false,options);

// A small explicit semantic space. Each reference passage is a dimension.
// Words that occur in the same reference material contribute to the same
// coordinates. Build once at the host, outside the input and render loops.
export function corpusEmbeddings({id,passages}={}) {
  if (typeof id!=='string' || !/^[!-~]{1,240}$/.test(id) ||
      !Array.isArray(passages) || passages.length<2 || passages.length>512)
    throw new TypeError('Expected a versioned reference corpus');
  const count = passages.length;
  const words = text=>text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu) ?? [];
  const vocabulary = new Map();
  for (const [i,passage] of passages.entries()) {
    if (typeof passage!=='string' || !passage.trim() || passage.length>2048)
      throw new TypeError('Invalid reference passage');
    for (const term of new Set(words(passage))) {
      if (!vocabulary.has(term)) vocabulary.set(term,[]);
      vocabulary.get(term).push(i);
    }
  }
  return Object.freeze({
    id:'corpus:'+id,
    async embed(text,{signal}) {
      signal.throwIfAborted();
      if (typeof text!=='string' || !text.trim() || text.length>8192) throw new TypeError('Expected embedding text');
      const vector = Array(count).fill(0);
      for (const term of new Set(words(text))) {
        const locations = vocabulary.get(term);
        if (!locations) continue;
        const weight = Math.log(count/locations.length)/Math.sqrt(locations.length);
        for (const i of locations) vector[i] += weight;
      }
      if (!vector.some(Boolean)) throw new Error('Outside reference vocabulary');
      return vector;
    }
  });
}
