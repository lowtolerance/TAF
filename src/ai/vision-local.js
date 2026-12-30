import {Buffer} from 'node:buffer';
import {parseUniqueJSON} from '../services/json.js';

const png = [137,80,78,71,13,10,26,10];
const invalid = ()=>{ throw new Error('Invalid vision stream'); };

function prepare(messages,image,native) {
  if (!Array.isArray(messages) || !messages.length || messages.length>32)
    throw new TypeError('Expected 1-32 messages');
  // Project only A1 fields. No previous attachments, media URLs or tool calls.
  const copy = Array.from(messages,({role,content})=>{
    if (!['system','user','assistant'].includes(role) || typeof content!=='string' || content.length>8192)
      throw new TypeError('Invalid message');
    return {role,content};
  });
  const last = copy.at(-1);
  if (last.role!=='user') throw new TypeError('Expected a final user message');
  if (image!==undefined) {
    if (!(image instanceof Uint8Array) || image.length>5*1024*1024 || !png.every((b,i)=>image[i]===b))
      throw new TypeError('Expected normalized PNG bytes');
    const data = Buffer.from(image).toString('base64');
    if (native) last.images = [data];
    else last.content = [
      {type:'text',text:last.content},
      {type:'image_url',image_url:{url:'data:image/png;base64,'+data}}
    ];
  }
  return copy;
}

// Bound the decoded stream as well as the text. A stalled or malformed
// response must never be presented as a completed inspection.
async function* records(body) {
  const decoder = new TextDecoder('utf-8',{fatal:true});
  let size=0, pending='';
  for await (const bytes of body) {
    size += bytes.length;
    if (size>1024*1024) invalid();
    const lines=(pending+decoder.decode(bytes,{stream:true})).split('\n');
    pending=lines.pop();
    if (pending.length>65536) invalid();
    for (const line of lines) {
      if (line.length>65536) invalid();
      yield line.trim();
    }
  }
  yield (pending+decoder.decode()).trim();
}

function local(native,{model,port=native ? 11434 : 8080}={}) {
  if (typeof model!=='string' || !model.trim() || model.length>256 || /[^ -~]/.test(model))
    throw new TypeError('Invalid vision model');
  if (!Number.isInteger(port) || port<1 || port>65535) throw new RangeError('Invalid port');
  const url='http://127.0.0.1:'+port+(native ? '/api/chat' : '/v1/chat/completions');
  return async function* generate(messages,{signal,image}) {
    signal.throwIfAborted();
    const input=prepare(messages,image,native);
    try {
      const response=await fetch(url,{
        method:'POST',redirect:'error',credentials:'omit',signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model,messages:input,stream:true})
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        invalid();
      }
      let length=0;
      for await (const line of records(response.body)) {
        signal.throwIfAborted();
        if (!line || (!native && line.startsWith(':'))) continue;
        if (!native && !line.startsWith('data:')) invalid();
        const data=native ? line : line.slice(5).trim();
        if (!native && data==='[DONE]' && length) return;
        const item=parseUniqueJSON(data,'Duplicate field');
        const choice=item?.choices?.[0];
        const delta=native ? item?.message : choice?.delta;
        const reason=native ? item?.done_reason : choice?.finish_reason;
        const end=native && item?.done===true;
        if (item?.error || (reason!=null && reason!=='stop') ||
            (!end && !delta) || (delta!=null && (typeof delta!=='object' || Array.isArray(delta))) ||
            (delta?.role!=null && delta.role!=='assistant') || delta?.tool_calls || delta?.function_call) invalid();
        const text=delta?.content;
        if (text!=null) {
          if (typeof text!=='string' || (length+=text.length)>8192) invalid();
          if (text) yield text;
        }
        if (end) {
          signal.throwIfAborted();
          if (!length) invalid();
          return;
        }
      }
      invalid();
    } catch {
      // Even parser errors can echo private input or model output.
      signal.throwIfAborted();
      throw new Error('Local vision unavailable');
    }
  };
}

export const ollamaVision = options=>local(true,options);
export const llamaCppVision = options=>local(false,options);
