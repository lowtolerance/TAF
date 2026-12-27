import {encodeJSON} from '../services/json.js';

// Keep encoded snapshots rather than aliases into an app's live model.
// A failed encoding must leave both the cursor and the redo branch intact.
export function createUndoHistory(initial, {limit=100,maxBytes=1024*1024}={}) {
  if (!Number.isInteger(limit)||limit<1||limit>1024||
      !Number.isInteger(maxBytes)||maxBytes<1||maxBytes>16*1024*1024)
    throw RangeError('Invalid undo history limit');
  function snapshot(state) {
    const json=encodeJSON(state,maxBytes);
    return {json,size:Buffer.byteLength(json)};
  }
  const items=[snapshot(initial)];
  let cursor=0, bytes=items[0].size, group;
  const read=()=>JSON.parse(items[cursor].json);
  function commit(next, {group:key}={}) {
    if (key!==undefined && (typeof key!=='string'||!key.length||key.length>128))
      throw TypeError('Invalid undo group');
    const entry=snapshot(next);
    if (entry.json===items[cursor].json) return false;
    while (items.length>cursor+1) bytes-=items.pop().size;
    if (key!==undefined && key===group && cursor>0) {
      bytes-=items.pop().size;
      cursor--;
    }
    if (items[cursor].json!==entry.json) {
      items.push(entry);
      cursor++;
      bytes+=entry.size;
      group=key;
    } else group=undefined;
    while (cursor>limit||bytes>maxBytes) {
      bytes-=items.shift().size;
      cursor--;
    }
    return true;
  }
  return Object.freeze({
    get value(){return read();},
    get canUndo(){return cursor>0;},
    get canRedo(){return cursor+1<items.length;},
    get bytes(){return bytes;},
    commit,
    endGroup(){group=undefined;},
    undo(){group=undefined; if (cursor>0) cursor--; return read();},
    redo(){group=undefined; if (cursor+1<items.length) cursor++; return read();},
    reset(next){
      const entry=snapshot(next);
      items.length=0;
      items.push(entry);
      cursor=0;
      bytes=entry.size;
      group=undefined;
    },
  });
}
