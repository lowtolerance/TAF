import {parseUniqueJSON} from '../services/json.js';

function fail(code,message) {
  throw Object.assign(code==='AI_LIMIT'?new RangeError(message):new Error(message),{code});
}

// Count the actual response body, including framing, partial lines and
// whitespace. Leaving the iterator early cancels the underlying reader.
async function* records(body) {
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0, pending='';
  function decode(bytes) {
    try { return bytes ? decoder.decode(bytes,{stream:true}) : decoder.decode(); }
    catch { fail('AI_MALFORMED','Malformed AI record'); }
  }
  for await (const bytes of body) {
    size+=bytes.byteLength;
    if (size>1024*1024) fail('AI_LIMIT','AI response too large');
    const chunk=pending+decode(bytes);
    let start=0,end;
    while ((end=chunk.indexOf('\n',start))>=0) {
      if (end-start>65536) fail('AI_LIMIT','AI record too long');
      const line=chunk.slice(start,end).trim();
      if (line) yield line;
      start=end+1;
    }
    pending=chunk.slice(start);
    if (pending.length>65536) fail('AI_LIMIT','AI record too long');
  }
  const last=(pending+decode()).trim();
  if (last) yield last;
}

// A complete JSON object in a text delta is still provisional. A model can
// report truncation in a later record, even when the HTTP stream ends cleanly.
export async function* localText(body,native,signal) {
  let length=0;
  for await (const line of records(body)) {
    signal.throwIfAborted();
    // Preserve optional SSE metadata and keepalive comments. An error
    // event or unexpected framing still invalidates the reply.
    if (!native && /^(?::|id:|retry:|event:\s*message$)/.test(line)) continue;
    if (!native && !line.startsWith('data:')) fail('AI_MALFORMED','Malformed AI record');
    const data=native ? line : line.slice(5).trim();
    if (!native && data==='[DONE]') {
      if (!length) fail('AI_INCOMPLETE','Incomplete AI response');
      return;
    }
    let item;
    try { item=parseUniqueJSON(data,'Duplicate field'); }
    catch { fail('AI_MALFORMED','Malformed AI record'); }
    const choice=item?.choices?.[0];
    const reason=native ? item?.done_reason : choice?.finish_reason;
    if (reason==='length') fail('AI_TRUNCATED','Local AI reply truncated');
    if (reason!=null && reason!=='stop') fail('AI_STOPPED','Local AI generation stopped');
    const delta=native ? item?.message : choice?.delta;
    const end=native && item?.done===true;
    if (item?.error || (!native && (!Array.isArray(item?.choices) || item.choices.length!==1)) ||
        (!end && !delta) || (delta!=null && (typeof delta!=='object' || Array.isArray(delta))) ||
        (delta?.role!=null && delta.role!=='assistant') || delta?.tool_calls || delta?.function_call)
      fail('AI_INVALID','Invalid AI response');
    const text=delta?.content;
    if (text!=null) {
      if (typeof text!=='string') fail('AI_INVALID','Invalid AI response');
      if ((length+=text.length)>8192) fail('AI_LIMIT','AI reply too long');
      if (text) yield text;
    }
    if (end) {
      signal.throwIfAborted();
      if (!length) fail('AI_INCOMPLETE','Incomplete AI response');
      return;
    }
  }
  fail('AI_INCOMPLETE','Incomplete AI response');
}
