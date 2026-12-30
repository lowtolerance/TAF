// Node only. The host retains connections, the input queue, authoritative
// state and all side effects. Workers receive one pure JSON request at a time.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { snapshot } from './migration.js';

const protocol = 1;
const maximum = 1 << 20;
async function checksum(url) {
  if (!(await lstat(url)).isFile()) throw Error('Expected regular installed worker file');
  return createHash('sha256').update(await readFile(url)).digest('hex');
}
function limit(value, max, min=1) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw RangeError('Invalid process limit');
  return value;
}

// Invoke once from a trusted, installed worker entry point.
export function serveWorker(prepare) {
  if (!process.send || typeof prepare !== 'function') throw Error('Expected worker IPC');
  let run, seq = 0, bytes = maximum, busy = false;
  process.once('disconnect', () => process.exit(0));
  process.on('message', async msg => {
    try {
      if (busy || msg?.protocol !== protocol || msg.seq !== seq) throw Error();
      busy = true;
      if (seq === 0) {
        bytes = limit(msg.bytes, maximum);
        run = await prepare(snapshot(msg.data, bytes));
        if (typeof run !== 'function') throw Error();
      }
      const data = seq === 0 ? true : snapshot(await run(snapshot(msg.data, bytes)), bytes);
      process.send({protocol, seq:seq++, data}, error => { if (error) process.exit(1); });
      busy = false;
    } catch { process.exit(1); } // no input, stack trace or secrets in the reply
  });
}

// One child and one queue. An IPC send returning false has still accepted
// the message. Wait for the corresponding reply and never send it twice.
function channel(entry, opts, lost) {
  const {maxBytes,capacity,drainMs} = opts;
  const env = process.platform === 'win32' ? {SystemRoot:process.env.SystemRoot} : {};
  // Never inherit host flags or accept arbitrary flags from the worker.
  const execArgv = opts.maxOldSpaceMiB===undefined ? [] : ['--max-old-space-size='+opts.maxOldSpaceMiB];
  const child = fork(entry, [], {env, execArgv, windowsHide:true,
    stdio:['ignore','ignore','ignore','ipc'], serialization:'json'});
  let finish, sent, seq = 0, draining = false, ended = false, deadline;
  const queue = [];
  const done = new Promise(resolve => { finish = resolve; });
  function settle(job, error, value) {
    clearTimeout(job.timer);
    job.signal?.removeEventListener('abort',job.abort);
    if (error) job.reject(error);
    else job.resolve(value);
  }
  function fail(reason) {
    if (ended) return;
    ended = true;
    clearTimeout(deadline);
    const error = Error('Worker ' + reason);
    if (sent) settle(sent,error);
    sent = undefined;
    for (const job of queue.splice(0)) settle(job,error);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (!draining) lost();
  }
  child.once('error', () => fail('failed'));
  // An explicitly disconnected IPC-only child may emit just exit.
  // Failed spawns can close without exit.
  function exited() {
    clearTimeout(deadline);
    fail('exited');
    finish();
  }
  child.once('exit',exited);
  child.once('close',exited);
  child.once('disconnect', () => { if (!draining || sent) fail('disconnected'); });
  function pump() {
    if (ended || sent) return;
    if (!queue.length) {
      if (draining && child.connected) child.disconnect();
      return;
    }
    sent = queue.shift();
    sent.seq = seq++;
    try {
      child.send({protocol,seq:sent.seq,bytes:maxBytes,data:sent.data}, error => {
        if (error) fail('send failed');
      });
    } catch { fail('send failed'); }
  }
  child.on('message', msg => {
    if (ended) return;
    try {
      if (!sent || msg?.protocol !== protocol || msg.seq !== sent.seq) throw Error();
      const data = snapshot(msg.data,maxBytes);
      if (sent.seq === 0 ? data !== true : sent.validate(data,sent.data) !== true) throw Error();
      settle(sent,null,data);
      sent = undefined;
      pump();
    } catch { fail('invalid reply'); }
  });
  return {
    pid:child.pid, done,
    get alive() { return !ended && !draining && child.connected; },
    get load() { return queue.length + Number(!!sent); },
    async send(value, timeout, validate, signal) {
      signal?.throwIfAborted();
      if (!this.alive) throw Error('Worker unavailable');
      if (this.load >= capacity) throw Error('Worker overloaded');
      const data = snapshot(value,maxBytes);
      return new Promise((resolve,reject) => {
        const job = {data,resolve,reject,validate,signal};
        job.abort = () => {
          // An in-flight reply still owns its sequence number and deadline.
          if (sent === job) reject(signal.reason);
          else {
            const index = queue.indexOf(job);
            if (index >= 0) queue.splice(index,1);
            settle(job,signal.reason);
          }
        };
        signal?.addEventListener('abort',job.abort,{once:true});
        job.timer = setTimeout(() => {
          if (sent === job) fail('timeout');
          else {
            const index = queue.indexOf(job);
            if (index >= 0) queue.splice(index,1);
            settle(job,Error('Worker queue timeout'));
          }
        },timeout);
        queue.push(job);
        pump();
      });
    },
    drain() {
      if (!ended && !draining) {
        draining = true;
        deadline = setTimeout(()=>fail('drain deadline'),drainMs);
        pump();
      }
      return done;
    },
    stop:()=>fail('stopped'),
  };
}

// Exactly one live slot, one staged candidate and bounded retiring children.
// A slot follows its single recovery attempt but never a different release.
export function createProcessHost(entry, {
  probe, validate, alternate, onEvent = ()=>{}, maxBytes=65536, capacity=64,
  startMs=5000, timeoutMs=500, drainMs=1500, maxOldSpaceMiB,
} = {}) {
  if (!(entry instanceof URL) || entry.protocol !== 'file:' || typeof probe !== 'function' ||
      typeof validate !== 'function') throw TypeError('Expected installed worker, probe and validator');
  // Both module paths come from the installing host. Never resolve a path
  // from an operator document or an IPC message.
  const releases = new Map([['primary',new URL(entry.href)]]);
  if (alternate !== undefined) {
    if (!(alternate instanceof URL) || alternate.protocol !== 'file:' || alternate.href === entry.href)
      throw TypeError('Expected a distinct installed alternate');
    releases.set('alternate',new URL(alternate.href));
  }
  const opts = {maxBytes:limit(maxBytes,maximum),capacity:limit(capacity,1024),
    drainMs:limit(drainMs,60000),
    maxOldSpaceMiB:maxOldSpaceMiB===undefined ? undefined : limit(maxOldSpaceMiB,4096,32)};
  limit(startMs,60000);
  limit(timeoutMs,60000);
  const children = new Set();
  let active, pending, previous, closed = false, version = 0;
  function report(type, slot) {
    try { onEvent(Object.freeze({type,version,pid:slot.io?.pid ?? null})); } catch {}
  }
  const valid = slot => !closed && (pending === slot || active === slot);
  async function launch(slot) {
    const url = releases.get(slot.release);
    const digest = await checksum(url);
    if (!valid(slot) || children.size >= 3 || (slot.digest && digest !== slot.digest))
      throw Error('Worker unavailable or changed');
    slot.digest = digest;
    const io = channel(url,opts,()=>{
      if (slot.io !== io || !valid(slot)) return;
      const recover = slot === active && slot.ready && !slot.retried;
      slot.ready = false;
      report('failed',slot);
      if (recover) {
        slot.retried = true;
        void io.done.then(async () => {
          if (!valid(slot)) return;
          try { await launch(slot); report('recovered',slot); }
          catch { if (valid(slot)) report('unavailable',slot); }
        });
      }
    });
    slot.io = io;
    children.add(io);
    void io.done.then(()=>children.delete(io));
    try {
      await io.send(slot.source,startMs);
      await io.send(probe(snapshot(slot.source,maxBytes)),startMs,slot.validate);
      if (digest !== await checksum(url) || !valid(slot) || !io.alive)
        throw Error('Worker changed during preparation');
      slot.ready = true;
    } catch (error) { io.stop(); throw error; }
  }
  async function prepare(source,release,digest) {
    if (!releases.has(release)) throw Error('Unknown installed worker');
    if (closed || pending) throw Error('Process host closed or candidate already staged');
    const slot = {source:snapshot(source,maxBytes),release,digest,ready:false,retried:false};
    slot.validate = (data,input)=>{
      const ok = validate(data,input,snapshot(slot.source,maxBytes));
      if (typeof ok?.then === 'function') Promise.resolve(ok).catch(()=>{});
      return ok === true;
    };
    slot.handle = Object.freeze({
      get ready() { return valid(slot) && slot.ready && slot.io.alive; },
      get pid() { return slot.io?.pid ?? null; },
      get load() { return slot.io?.load ?? 0; },
      get build() { return slot.digest; },
      release,
      async request(input,{signal}={}) {
        if (active !== slot || !slot.handle.ready) throw Error('Worker unavailable');
        return slot.io.send(input,timeoutMs,slot.validate,signal);
      },
    });
    pending = slot;
    try {
      await launch(slot);
      if (!valid(slot) || !slot.handle.ready) throw Error('Worker discarded');
      report('staged',slot);
      return slot.handle;
    } catch (error) {
      if (pending === slot) pending = undefined;
      slot.io?.stop();
      throw error;
    }
  }
  return Object.freeze({
    get current() { return active?.handle; },
    get pending() { return pending?.handle; },
    get version() { return version; },
    stage(source,release=active?.release ?? 'primary') {
      return prepare(source,release,active?.release === release ? active.digest : undefined);
    },
    async stagePrevious() {
      if (!previous) throw Error('No previous worker');
      return prepare(previous.source,previous.release,previous.digest);
    },
    discard(ticket) {
      if (!pending || pending.handle !== ticket) throw Error('Stale worker');
      const slot = pending;
      pending = undefined;
      slot.io?.stop();
    },
    commit(ticket) {
      if (closed || !pending || pending.handle !== ticket || !ticket.ready) throw Error('Stale worker');
      const old = active;
      previous = old && {source:old.source,release:old.release,digest:old.digest};
      active = pending;
      pending = undefined;
      version++;
      old?.io?.drain();
      report('published',active);
    },
    async close() {
      closed = true;
      active = pending = previous = undefined;
      await Promise.all(Array.from(children,io=>io.drain()));
    },
  });
}
