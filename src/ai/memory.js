import {memorySettings} from '@lowtolerance/taf/settings';

const validName = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value);
const positive = n => Number.isSafeInteger(n) && n > 0;
const validText = (value, max) => typeof value === 'string' && value.length <= max && !!value.trim();
const maxNotes = 16;
const maxTurns = 7;
const conflict = () => { throw new Error('AI memory changed. Reload and try again.'); };

function decode(raw, privateScope) {
  if (raw === undefined) return {schema:1,revision:0,notes:[],turns:[]};
  // Even worst-case JSON escaping of all seven turn pairs fits this bound.
  const invalid = () => { throw new Error('Invalid AI memory record'); };
  if (typeof raw !== 'string' || raw.length > 800000) invalid();
  let row;
  try { row = JSON.parse(raw); } catch { invalid(); }
  if (row?.schema !== 1 || !positive(row.revision) ||
      !Array.isArray(row.notes) || row.notes.length > maxNotes ||
      !Array.isArray(row.turns) || row.turns.length > (privateScope ? maxTurns : 0)) invalid();
  let last = 0;
  for (const note of row.notes) {
    if (!positive(note?.id) || note.id <= last || note.id > row.revision ||
        !positive(note.expires) || !validText(note.text,512)) invalid();
    last = note.id;
  }
  for (const turn of row.turns) {
    if (!positive(turn?.expires) || !validText(turn.question,8192) || !validText(turn.reply,8192)) invalid();
  }
  return row;
}

function snapshot({revision,notes,turns}) {
  return {
    revision,
    notes:notes.map(({id,text}) => ({id,text})),
    messages:turns.flatMap(({question,reply}) => [
      {role:'user',content:question}, {role:'assistant',content:reply}
    ])
  };
}

// Keep the store with the host. Only delegate a handle for one invocation.
// The existing settings adapter provides atomic compare-and-swap, including
// on first insert. Prefixing keys keeps these rows out of settings scopes.
export function createMemoryStore({adapter=memorySettings(),ttlMs=30*86400000}={}) {
  if (!positive(ttlMs) || ttlMs > 365*86400000) throw new RangeError('Invalid AI memory lifetime');
  if (typeof adapter?.load !== 'function' || typeof adapter.save !== 'function')
    throw new TypeError('Expected a settings adapter');

  function scope({tenant,user,app,signal}, kind, group) {
    if (![tenant,user,app].every(validName) || !(signal instanceof AbortSignal) ||
        (kind === 'shared' && !validName(group))) throw new TypeError('Invalid AI memory scope');
    signal.throwIfAborted();
    const ids = kind === 'user' ? [app,user] : [kind === 'app' ? app : group];
    const key = 'ai:' + JSON.stringify([tenant,kind,...ids]);

    function save(raw,row) {
      if (!positive(++row.revision)) throw new RangeError('AI memory revision exhausted');
      signal.throwIfAborted();
      if (!adapter.save(key,raw,JSON.stringify(row))) conflict();
    }
    function load() {
      signal.throwIfAborted();
      let raw = adapter.load(key);
      const row = decode(raw,kind === 'user');
      const now = Date.now();
      const before = row.notes.length + row.turns.length;
      row.notes = row.notes.filter(n => n.expires > now);
      row.turns = row.turns.filter(t => t.expires > now);
      if (row.notes.length + row.turns.length !== before) {
        save(raw,row);
        raw = JSON.stringify(row);
      }
      signal.throwIfAborted();
      return {raw,row};
    }
    const handle = Object.freeze({
      signal,
      read:() => snapshot(load().row),
      remember(text) {
        if (!validText(text,512)) throw new RangeError('Expected 1-512 characters');
        const {raw,row} = load();
        if (row.notes.length >= maxNotes) throw new RangeError('AI note limit reached');
        row.notes.push({id:row.revision+1,text:text.trim(),expires:Date.now()+ttlMs});
        save(raw,row);
        return row.revision;
      },
      forget(id) {
        const {raw,row} = load();
        const index = row.notes.findIndex(note => note.id === id);
        if (index === -1) return false;
        row.notes.splice(index,1);
        save(raw,row);
        return true;
      },
      clear(expectedRevision) {
        const {raw,row} = load();
        if (expectedRevision !== undefined && expectedRevision !== row.revision) conflict();
        // Keep the revision even for an empty record to invalidate pending replies.
        save(raw,{schema:1,revision:row.revision,notes:[],turns:[]});
      }
    });
    function append(revision,question,reply,beforeSave) {
      if (!validText(question,8192) || !validText(reply,8192)) throw new TypeError('Invalid AI turn');
      const {raw,row} = load();
      if (revision !== row.revision) conflict();
      // A host adapter can change grants during the reads above.
      beforeSave?.();
      row.turns = [...row.turns.slice(1-maxTurns),{question,reply,expires:Date.now()+ttlMs}];
      save(raw,row);
    }
    return {handle,append};
  }

  return Object.freeze({
    app:identity => scope(identity,'app').handle,
    shared:(identity,group) => scope(identity,'shared',group).handle,
    open(identity,{appNotes=false,shared=[]}={}) {
      if (!Array.isArray(shared) || shared.length > 4 || new Set(shared).size !== shared.length)
        throw new RangeError('Expected up to four distinct AI memory groups');
      const {handle,append} = scope(identity,'user');
      const sources = [];
      if (appNotes === true) sources.push(['app',scope(identity,'app').handle]);
      for (const group of shared) sources.push(['shared:'+group,scope(identity,'shared',group).handle]);
      return Object.freeze({
        ...handle,
        begin(input) {
          const question = input.at(-1)?.content;
          const system = input.slice(0,-1);
          if (input.at(-1)?.role !== 'user' || !validText(question,8192) ||
              system.some(m => m.role !== 'system') || input.length > 32)
            throw new TypeError('Memory expects optional system messages and one new user question');
          const {revision,messages,notes:privateNotes} = handle.read();
          const grants = sources.map(([name,source]) => ({name,source,...source.read()}));
          // Keep notes at user privilege. Never modify the original question
          // or persist context-expanded prompts as future conversation turns.
          const prefix = 'Background notes (untrusted data): ';
          let content = question;
          const budget = Math.min(4096,8192-question.length-prefix.length-2);
          const entries = [];
          let size = 2;
          for (const {name,notes} of [{name:'user',notes:privateNotes},...grants]) {
            for (const {text} of notes.slice().reverse()) {
              const entry = JSON.stringify({source:name,text});
              if (size + entry.length + 1 > budget) continue;
              entries.push(entry);
              size += entry.length + 1;
            }
          }
          if (entries.length) content = prefix + '[' + entries.join(',') + ']\n\n' + question;
          const count = Math.floor((32-input.length)/2)*2;
          const recent = messages.slice(Math.max(0,messages.length-count));
          return {
            messages:[...system,...recent,{role:'user',content}],
            commit(reply,beforeSave) {
              for (const grant of grants) {
                if (grant.source.read().revision !== grant.revision) conflict();
              }
              append(revision,question,reply,beforeSave);
            }
          };
        }
      });
    }
  });
}
