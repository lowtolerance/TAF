// Keep the receiver talking during a large binary message. On Windows
// loopback a stalled TCP send queue can otherwise block both media tracks.
// ws reassembles the fragments into the original single message. The protocol
// allows control frames between fragments and browsers answer automatically.
export function mediaWrites(ws,windows=process.platform==='win32') {
  function send(bytes) {
    if(!windows) return ws.send(bytes);
    for(let pos=0;pos<bytes.length;pos+=8192){
      ws.ping();
      ws.send(bytes.subarray(pos,pos+8192),{fin:pos+8192>=bytes.length});
    }
  }
  return {audio:send,video:send};
}
