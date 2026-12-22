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

// Compare against the last painted snapshot, even if several frames were
// coalesced. Style runs can start on a previous row and span many rows.
export function changedRows(before, after, blinkChanged) {
  const {cols,rows,ch,styles} = after;
  const dirty = new Uint8Array(rows);
  if (!before || before.cols !== cols || before.rows !== rows) return dirty.fill(1);
  let oldRun = 0, run = 0;
  for (let i=0; i<ch.length; i++) {
    if (before.styles[oldRun+1]?.[0] === i) oldRun++;
    if (styles[run+1]?.[0] === i) run++;
    const prev = before.styles[oldRun], next = styles[run];
    if (ch[i] !== before.ch[i] || prev[1] !== next[1] || prev[2] !== next[2] ||
        prev[3] !== next[3] || (blinkChanged && (next[3]&16))) dirty[Math.floor(i/cols)] = 1;
  }
  // Repaint the old underline even when it moves to another row or hides.
  if (before.cursor.visible) dirty[before.cursor.y] = 1;
  if (after.cursor.visible) dirty[after.cursor.y] = 1;
  return dirty;
}
