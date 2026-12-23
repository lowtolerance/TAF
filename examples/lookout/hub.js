// One hub per folder. It owns the schedule, every decision about incidents,
// the single history writer and the releases in use. Screens only read from it
// and ask it to act, which is why they can all be replaced while it runs.
import { mkdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createLiveResource, createUpdateManager, readJsonFile, watchJsonFile } from '@lowtolerance/taf/runtime';
import { createProcessHost } from '@lowtolerance/taf/runtime/process';
import { boardReleases, createBoard } from './boards.js';
import { prepareConfig, starter } from './config.js';
import { available, historyReleases, lockFolder, openHistory, selectedRelease } from './history.js';
import { createIncidentForm, formReleases } from './incident.js';

const checkerReleases = {
  '1.0':{title:'One attempt per check', entry:'primary', source:{}},
  '1.1':{title:'Tries a failure once more before reporting it', entry:'alternate', source:{}},
  broken:{title:'Deliberately broken: returns nonsense', entry:'alternate', source:{fault:true}},
};
const self = {id:'self-test', kind:'disk', target:'.', free:0};
const words = /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]{0,120}$/u;

// A worker's answer is checked field by field against what was asked.
export function validReply(reply, {checks}) {
  return Array.isArray(reply) && reply.length === checks.length && reply.every((r, i) =>
    r && r.id === checks[i].id && ['up','warn','down'].includes(r.status) &&
    Number.isSafeInteger(r.ms) && r.ms >= 0 && typeof r.detail === 'string' && words.test(r.detail));
}
const pick = (table, id) => {
  if (typeof id !== 'string' || !Object.hasOwn(table,id)) throw Error('Unknown release');
  return table[id];
};
const describe = table => ({release}) => ['Release ' + release, pick(table,release).title];

export async function openHub({dir, title = 'Lookout', config = starter, now = Date.now, tickMs = 200, watchMs = 1000}) {
  if (!available) throw Error('Lookout needs Node.js 22.13 or newer for its history file');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const path = join(dir,'lookout.json');
  const unlock = lockFolder(dir);
  const cleanup = [unlock];
  try {
    if (!existsSync(path)) {
      writeFileSync(path+'.tmp',JSON.stringify(config,null,2)+'\n',{mode:0o600});
      renameSync(path+'.tmp',path);
    }
    return await build();
  } catch (error) {
    for (const undo of cleanup.reverse()) await undo();
    throw error;
  }

  async function build() {
    const started = now();
    let store = openHistory(dir,selectedRelease(dir)), closed = false, revision = 1, dropped = 0;
    cleanup.push(() => store?.close());
    const log = [], states = new Map(), listeners = new Set();
    let problem = '', ran = 0, applied = 0, nextUptime = 0;
    const changed = () => { revision++; };
    function say(text) { log.unshift({at:now(),text}); log.length = Math.min(log.length,60); changed(); }
    // A storage failure must not stop monitoring. Show it and carry on.
    function save(action, fallback) {
      try { const value = action(store); if (problem.startsWith('History')) problem = ''; return value; }
      catch (error) { problem = 'History could not be saved: ' + (error.code ?? error.message); changed(); return fallback; }
    }

    // ── Configuration: createLiveResource ───────────────────────────────────
    const live = createLiveResource(await readJsonFile(path),{prepare:prepareConfig});
    cleanup.push(live.close);
    function adopt() {
      const {checks} = live.current, keep = new Set(checks.map(c => c.id));
      for (const [id,s] of states) if (!keep.has(id)) {
        const open = store.openIncident(id);
        if (open) store.end(open.id,now());
        states.delete(id);
      }
      for (const check of checks) {
        const old = states.get(check.id);
        if (old && JSON.stringify(old.check) === JSON.stringify(check)) continue;
        const history = store.recent(check.id,60), last = history.at(-1);
        states.set(check.id,{check, status:last?.status ?? 'new', ms:last?.ms ?? 0, detail:last?.detail ?? 'Not checked yet',
          at:last?.at ?? 0, due:now(), streak:0, history, incident:store.openIncident(check.id) ?? null,
          day:store.uptime(check.id,now()), long:store.longUptime(check.id)});
      }
      changed();
    }
    adopt();
    let configError = '';
    const unwatch = watchJsonFile(path,live,{intervalMs:watchMs, onStage() { configError = ''; },
      onError(error) {
        const reason = error instanceof SyntaxError ? 'it is not valid JSON' : error.code === 'ENOENT' ? 'the file is missing' : error.message;
        configError = 'lookout.json not applied: ' + reason;
        say(configError);
      }});
    cleanup.push(unwatch);

    // ── Checker: createProcessHost ──────────────────────────────────────────
    const workers = createProcessHost(new URL('./checker-1.0.js',import.meta.url),{
      alternate:new URL('./checker-1.1.js',import.meta.url),
      probe:() => ({checks:[self]}), validate:validReply, timeoutMs:15000, drainMs:15000, maxBytes:262144,
      onEvent({type}) {
        if (closed) return;
        if (type === 'failed' && workers.current && !workers.current.ready) say('The checker stopped. Restarting it');
        if (type === 'recovered') say('The checker is running again');
      },
    });
    cleanup.push(() => workers.close());
    const worker = {id:'1.0', pending:null, ticket:null, previous:null, revision:1, version:1, health:'unchecked', busy:false};
    async function startWorker(id) {
      const about = checkerReleases[id];
      workers.commit(await workers.stage(about.source,about.entry));
      worker.id = id;
    }
    const wanted = store.get('release:checker');
    try { await startWorker(Object.hasOwn(checkerReleases,wanted ?? '') ? wanted : '1.0'); }
    catch { await startWorker('1.0'); }

    // ── Screens and history: createUpdateManager ────────────────────────────
    const manager = createUpdateManager();
    cleanup.push(manager.close);
    const remembered = (name, table) => {
      const id = store.get('release:'+name);
      return {release:Object.hasOwn(table,id ?? '') ? id : '1.0'};
    };
    const board = manager.register('board',remembered('board',boardReleases),
      {policy:'resume',describe:describe(boardReleases),prepare:({release}) => { pick(boardReleases,release); return createBoard(release); }});
    const form = manager.register('form',remembered('form',formReleases),
      {policy:'drain',describe:describe(formReleases),prepare:({release}) => { pick(formReleases,release); return createIncidentForm(release); }});
    const history = manager.registerService('history',{release:store.release,format:1},{
      describe:describe(historyReleases),
      compatible:(a,b) => a.format === 1 && b.format === 1 && Object.hasOwn(historyReleases,b.release),
      active:() => listeners.size,
      canCommit:() => !closed,
      checkpoint:() => store.checkpoint(),
      release() { store.close(); store = undefined; return true; },
      acquire({release},receipt) {
        let next;
        try {
          next = openHistory(dir,release);
          if (next.receipt() !== receipt) { next.close(); return false; }
        } catch { next?.close(); return false; }
        store = next;
        return true;
      },
      healthy:() => store.healthy(),
      commit:() => store.select(),
    });

    // One shape for the Updates screen, whichever mechanism is underneath.
    const current = lines => lines[0].slice(8);
    function managed(id, title, what, table, entry) {
      const act = (verb, done) => expected => {
        const result = entry[verb](expected);
        if (done) {
          applied++;
          if (id !== 'history') save(s => s.set('release:'+id,current(result.current)));
          else for (const s of states.values()) s.long = store.longUptime(s.check.id);
          say(title + (verb === 'rollback' ? ' went back to ' : ' is now ') + result.current[0].toLowerCase());
        }
        changed();
        return result;
      };
      return {id, title, what, releases:table, inspect:entry.inspect,
        async stage(release, expected) { try { return entry.stage(id === 'history' ? {release,format:1} : {release},expected); } finally { changed(); } },
        apply:act('apply',true), rollback:act('rollback',true), discard:act('discard')};
    }
    const lines = id => id && ['Release ' + id, checkerReleases[id].title];
    function verify(expected) {
      if (worker.busy) throw Error('The checker is still being tested');
      if (expected !== worker.revision) throw Error('Stale update review');
      worker.revision++;
    }
    function promote(verb) {
      workers.commit(worker.ticket);
      worker.previous = verb === 'rollback' ? null : worker.id;
      worker.id = worker.pending;
      worker.pending = worker.ticket = null;
      worker.version++; worker.health = 'healthy'; applied++;
      save(s => s.set('release:checker',worker.id));
      say('Checker ' + (verb === 'rollback' ? 'went back to' : 'is now') + ' release ' + worker.id);
    }
    async function trial(id) {
      worker.busy = true;
      changed();
      const about = pick(checkerReleases,id);
      try { worker.ticket = await workers.stage(about.source,about.entry); worker.pending = id; }
      catch { worker.health = 'rejected'; say('Checker release ' + id + ' failed its test run. Nothing changed'); throw Error('It failed its test run, so the current checker stays'); }
      finally { worker.busy = false; worker.revision++; changed(); }
    }
    function drop() {
      if (worker.ticket) workers.discard(worker.ticket);
      worker.ticket = worker.pending = null;
    }
    const checker = {id:'checker', title:'Checker', what:'Runs the checks, in its own process', releases:checkerReleases,
      inspect:() => ({name:'checker', policy:'process', revision:worker.revision, version:worker.version, active:workers.current?.load ?? 0,
        fenced:false, health:worker.health, pid:workers.current?.pid ?? null, current:lines(worker.id), pending:lines(worker.pending), previous:lines(worker.previous)}),
      async stage(id, expected) { verify(expected); drop(); await trial(id); return this.inspect(); },
      apply(expected) { if (!worker.ticket?.ready) throw Error('No staged update'); verify(expected); promote('apply'); return this.inspect(); },
      async rollback(expected) {
        if (worker.pending || !worker.previous) throw Error('Nothing to go back to');
        verify(expected);
        await trial(worker.previous);
        promote('rollback');
        return this.inspect();
      },
      discard(expected) { verify(expected); drop(); changed(); return this.inspect(); }};
    const parts = [
      managed('board','Board','The main screen. Open boards switch over in place',boardReleases,board),
      managed('form','Incident form','Anyone writing a note finishes on the old form first',formReleases,form),
      checker,
      managed('history','History','The one writer of the history file',historyReleases,history),
    ];

    // ── Schedule ────────────────────────────────────────────────────────────
    let inflight = false, retryAt = 0;
    function settle(result) {
      const s = states.get(result.id), {failures} = live.current, before = s.status;
      Object.assign(s,{status:result.status,ms:result.ms,detail:result.detail,at:result.at});
      s.history.push(result);
      if (s.history.length > 60) s.history.shift();
      s.streak = result.status === 'down' ? s.streak+1 : 0;
      if (s.streak >= failures && !s.incident) {
        s.incident = save(h => h.incident(h.start(s.check.id,result.at,result.detail)),null);
        say(s.check.name + ' is down. ' + result.detail);
        for (const fn of listeners) fn();
      } else if (s.incident && result.status !== 'down') {
        save(h => h.end(s.incident.id,result.at));
        s.incident = null;
        say(s.check.name + ' is back up');
      } else if (before !== result.status && result.status === 'warn') say(s.check.name + ': ' + result.detail);
    }
    async function run(due) {
      inflight = true;
      const from = workers.current;
      for (const s of due) s.due = Infinity;
      try {
        const reply = await from.request({checks:due.map(s => ({...s.check}))});
        if (closed) return;
        const at = now();
        // A check that was edited or removed meanwhile keeps no stale result.
        const fresh = reply.filter((r, i) => states.get(r.id) === due[i]).map(r => ({...r,at}));
        save(h => h.record(fresh));
        fresh.forEach(settle);
        ran += fresh.length;
        // Confirm a first failure soon, even for a check that runs hourly.
        for (const s of due) s.due = at+(s.streak && !s.incident ? Math.min(s.check.every,15) : s.check.every)*1000;
        if (at >= nextUptime) {
          nextUptime = at+10000;
          for (const s of states.values()) { s.day = save(h => h.uptime(s.check.id,at),s.day); s.long = save(h => h.longUptime(s.check.id),s.long); }
        }
        changed();
      } catch {
        // The checker failed, not the things it checks. Ask again, blame no one.
        for (const s of due) s.due = now()+500;
      } finally { inflight = false; }
    }
    async function revive() {
      retryAt = now()+10000;
      try { await startWorker(worker.id); worker.previous = null; worker.revision++; say('The checker is running again'); }
      catch { say('The checker could not start. Trying again in 10 s'); }
    }
    function tick() {
      if (closed) return;
      if (!inflight && live.pending) {
        const before = JSON.stringify(live.current);
        live.commit();
        adopt();
        if (JSON.stringify(live.current) !== before) say('lookout.json applied: ' + live.current.checks.length + (live.current.checks.length === 1 ? ' check' : ' checks'));
      }
      if (inflight || worker.busy) return;
      if (!workers.current.ready) {
        // TAF restarts a crashed worker once. After that it is up to the host.
        if (!retryAt) retryAt = now()+3000;
        else if (now() >= retryAt && !workers.pending) void revive();
        return;
      }
      retryAt = 0;
      const due = [...states.values()].filter(s => s.due <= now());
      if (due.length) void run(due);
    }
    const timer = setInterval(tick,tickMs);
    cleanup.push(() => clearInterval(timer));

    const who = name => String(name ?? '').replace(/[^\p{L}\p{N} ._-]/gu,'').slice(0,24) || 'someone';
    const incidentOf = id => [...states.values()].find(s => s.incident?.id === id);
    function refresh(id) { const s = incidentOf(id); if (s) s.incident = save(h => h.incident(id),s.incident); changed(); }
    const hub = {
      title, path, parts, log, started, now,
      board:board.app, form:form.app,
      get revision() { return revision; },
      get problem() { return configError || problem || (workers.current.ready ? '' : 'Checks are paused while the checker restarts'); },
      get screens() { return listeners.size; }, get dropped() { return dropped; },
      get ran() { return ran; }, get applied() { return applied; },
      get checks() { return [...states.values()]; },
      state:id => states.get(id),
      incidents:() => save(h => h.incidents(),[]),
      incident:id => save(h => h.incident(id)),
      lastIncident:name => save(h => h.lastIncident(name)),
      notes:id => save(h => h.notes(id),[]),
      acknowledge(id, name) {
        const done = save(h => h.acknowledge(id,who(name),now()),false);
        if (done) say(who(name) + ' is on ' + store.incident(id).name);
        refresh(id);
        return done;
      },
      note(id, name, text, cause) {
        const clean = String(text).replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ').trim().slice(0,400);
        const ok = save(h => { if (clean) h.note(id,who(name),now(),clean); if (cause !== undefined) h.cause(id,String(cause).slice(0,24)); return true; },false);
        refresh(id);
        return ok;
      },
      checkNow(id) { const s = states.get(id); if (s && s.due !== Infinity) s.due = 0; },
      /** Count a screen, and ring its bell when something goes down. */
      watch(bell = () => {}) {
        listeners.add(bell);
        changed();
        return failed => { listeners.delete(bell); if (failed) dropped++; changed(); };
      },
      async close() {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        unwatch();
        await workers.close();
        manager.close();
        live.close();
        store?.close();
        unlock();
      },
    };
    say('Watching ' + states.size + (states.size === 1 ? ' check' : ' checks'));
    return hub;
  }
}
