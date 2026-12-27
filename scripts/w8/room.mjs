// Trusted, single-process reference only. The host authenticates identities,
// owns the clock and calls sweep on its existing tick. Give callers only their
// endpoint. Each room has its own hub and a fixed, pre-authorized roster.
import {randomUUID} from 'node:crypto';
import {createHub} from '@lowtolerance/taf/interop';

const topic = 'room.public.v1';
const grace = 30000;
const delay = 120000;

export function createRoom({tenant, owner, guest, spectators = [], now = () => performance.now()}) {
  if (!tenant || !owner || !guest || owner === guest) throw TypeError('Invalid roster');
  const seats = new Map();
  const viewers = new Map();
  if (!Array.isArray(spectators) || spectators.length > 64) throw RangeError('Spectator roster');
  const allowed = new Set(spectators);
  const history = [];
  let closed = false, revision = 0, value = 0, turn = owner;
  let lastSample = -Infinity, published;
  const hub = createHub({now, leaseMs:grace, canSee:()=>true, canView:()=>true});
  const open = (user, options) => hub.open({tenant,user,app:'room',...options});
  for (const user of [owner,guest]) {
    open(user,{}).close(); // Validate host identity before reserving the seat.
    seats.set(user,{sequence:0, moves:0});
  }

  function close() {
    closed = true;
    for (const seat of seats.values()) seat.endpoint?.disconnect();
    for (const viewer of viewers.values()) viewer.close();
    history.length = 0;
    published = undefined;
  }

  function sweep() {
    if (closed) return;
    const time = now();
    for (const seat of seats.values()) {
      if (seat.until <= time) return close();
      if (seat.endpoint && !seat.port.renew()) seat.endpoint.disconnect();
    }
    for (const viewer of viewers.values()) if (viewer.until <= time) viewer.close();

    // Sample the public projection at most once a second. Never backdate a
    // frame after a stalled host, or put private state in the delay buffer.
    while (history.length && history[0].at + delay <= time) {
      published = history.shift();
    }
    if (time-lastSample >= 1000) {
      history.push({at:time, revision, lines:['Shared total ' + value]});
      lastSample = time;
    }
    for (const viewer of viewers.values()) {
      if (published && viewer.sent !== published.revision) {
        if (!viewer.feed.update(published.lines)) viewer.close();
        else viewer.sent = published.revision;
      }
    }
  }

  function connect({tenant:scope,user,signal}, token) {
    sweep();
    const seat = seats.get(user);
    if (closed || scope !== tenant || !seat || seat.endpoint || token !== seat.token ||
        !(signal instanceof AbortSignal) || signal.aborted) return;
    const port = open(user,{grants:['presence']});
    port.enter();
    seat.token = randomUUID();
    seat.until = undefined;
    revision++;
    const active = () => !closed && seat.endpoint === endpoint;
    function disconnect() {
      if (seat.endpoint !== endpoint) return;
      signal.removeEventListener('abort',disconnect);
      seat.port = undefined;
      seat.endpoint = undefined;
      seat.until = now()+grace;
      revision++;
      port.close();
    }
    const endpoint = Object.freeze({
      token:seat.token,
      disconnect,
      end() {
        sweep();
        if (active() && user === owner) close();
      },
      read() {
        sweep();
        if (!active()) return;
        return {revision, value, turn, moves:seat.moves, next:seat.sequence+1,
          ready:[...seats.values()].every(s=>s.endpoint)};
      },
      // Arrival order is authoritative. Only a successful move consumes a
      // sequence number. A stale client reads again before retrying.
      input(sequence, base, key) {
        sweep();
        if (!active() || !Number.isSafeInteger(sequence) || sequence !== seat.sequence+1 ||
            base !== revision || user !== turn || ![...seats.values()].every(s=>s.endpoint) ||
            (key !== '+' && key !== '-')) return false;
        value += key === '+' ? 1 : -1;
        seat.sequence = sequence;
        seat.moves++;
        turn = user === owner ? guest : owner;
        revision++;
        return true;
      },
    });
    seat.port = port;
    seat.endpoint = endpoint;
    signal.addEventListener('abort',disconnect,{once:true});
    return endpoint;
  }

  function spectate({tenant:scope,user,signal}) {
    sweep();
    if (closed || scope !== tenant || seats.has(user) || !allowed.has(user) ||
        viewers.has(user) || viewers.size >= 16 ||
        !(signal instanceof AbortSignal) || signal.aborted) return;
    // A separate feed per viewer lets late arrivals subscribe without
    // replacing another viewer's lease. Only the intended port gets the offer.
    const channel = createHub({now, leaseMs:grace,
      canSee:(viewer,source)=>viewer===user && source===owner,
      canView:({viewer,source})=>viewer.user===user && source.user===owner});
    const receiver = channel.open({tenant,user,app:'room',grants:['watch','spectate'],subscribe:[topic]});
    const source = channel.open({tenant,user:owner,app:'room',grants:['presence','share'],publish:[topic]});
    let view;
    receiver.subscribe(topic,event=>{ view = receiver.openView(event.view.token,'full'); });
    source.enter();
    const feed = source.shareView(topic,'Delayed session',{ttlMs:grace});
    feed.update(published?.lines ?? ['Waiting for delayed view']);
    const entry = {feed, sent:published?.revision, until:now()+grace, close:detach};
    viewers.set(user,entry);
    function detach() {
      if (viewers.get(user)!==entry) return;
      signal.removeEventListener('abort',detach);
      viewers.delete(user);
      receiver.close();
      source.close();
    }
    signal.addEventListener('abort',detach,{once:true});
    return Object.freeze({
      close:detach,
      read() {
        sweep();
        if (viewers.get(user)!==entry) return;
        if (!view || !source.renew()) return;
        entry.until = now()+grace;
        return view?.read();
      },
    });
  }

  return Object.freeze({connect,spectate,sweep,close,
    revoke(user) {
      if (seats.has(user)) return close();
      allowed.delete(user);
      viewers.get(user)?.close();
    },
    stats:()=>({closed,players:hub.stats().ports,viewers:viewers.size,frames:history.length}),
  });
}
