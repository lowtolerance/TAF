// A single in-flight HTTP request preserves event order. While it is in
// flight, combine adjacent key events into the server's bounded key batches.
export function inputQueue(current, send, failed) {
  let pending = [], running = false;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (pending.length) {
        const {session, data} = pending.shift();
        if (session !== current()) continue;
        try { await send(session, data); }
        catch (error) { if (session === current()) failed(error); }
      }
    } finally { running = false; }
  }
  return data => {
    const session = current();
    if (!session) return;
    const tail = pending.at(-1);
    if (data.type === 'keys' && tail?.session === session && tail.data.type === 'keys' &&
        tail.data.keys.length + data.keys.length <= 128) {
      tail.data = {type:'keys',keys:[...tail.data.keys,...data.keys]};
    } else pending.push({session,data});
    void drain();
  };
}

// Snapshots are complete, so only the newest one needs painting on the next
// display frame. Do not let an animation create a backlog of canvas paints.
export function frameScheduler(requestFrame, paint) {
  let scheduled = false;
  return () => {
    if (scheduled) return;
    scheduled = true;
    requestFrame(() => { scheduled = false; paint(); });
  };
}
