// One writer per connection. The native mixer emits PCM just ahead of
// the image. Flush the two websocket messages in one TCP write when the
// encoder finishes promptly, without changing either message on the wire.
export function mediaWrites(network,ws) {
  let timer;
  function flush(){
    if(timer===undefined) return;
    clearTimeout(timer);
    timer=undefined;
    network.uncork();
  }
  ws.once('close',flush);
  return {
    audio(bytes) {
      if(timer===undefined) {
        network.cork();
        timer=setTimeout(flush,8);
      }
      try { ws.send(bytes); }
      catch(error) { flush(); throw error; }
    },
    video(bytes) {
      try { ws.send(bytes); }
      finally { flush(); }
    },
    flush,
  };
}
