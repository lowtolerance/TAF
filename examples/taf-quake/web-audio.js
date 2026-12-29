// This module also runs in a browser. One dedicated authenticated socket per
// listener, independent of the terminal transport. No terminal control bytes.
const rate = 22050;
const maxBytes = Math.floor(rate / 2) * 4;

export function validPCM(bytes) {
  return bytes instanceof Uint8Array && bytes.length > 0 &&
    bytes.length % 4 === 0 && bytes.length <= maxBytes;
}

// Use the optional TAF Audio service in the page or on the local machine.
// The service owns consent, effects level, mute and mixer backpressure.
export function pcmStream(service) {
  const stream = service.stream?.({channel:'effects'});
  return {
    push(bytes) {
      if (!stream?.active || !validPCM(bytes)) return false;
      const samples = new Int16Array(bytes.length / 2);
      const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      for (let i = 0; i < samples.length; i++) samples[i] = input.getInt16(i * 2, true);
      stream.push(samples, rate);
      return stream.active;
    },
    stop() { stream?.stop(); },
  };
}

// Server side. The host rechecks the session grant on every packet. Limit the
// backlog to about 100 ms, preferring fresh sound after a network stall.
export function socketAudioSink(socket, allowed) {
  return pcm => {
    if (!validPCM(pcm) || socket.readyState !== 1 || socket.bufferedAmount > rate * 0.4 ||
        allowed() !== true) return false;
    socket.send(pcm);
    return true;
  };
}

// Browser side. Bind a fresh socket after the host verifies consent. Call
// detach when leaving the game, changing callers or revoking the grant.
export function listenAudio(socket, service) {
  const stream = pcmStream(service);
  socket.binaryType = 'arraybuffer';
  function data(event) {
    if (event.data instanceof ArrayBuffer) stream.push(new Uint8Array(event.data));
  }
  function detach() {
    socket.removeEventListener('message', data);
    socket.removeEventListener('close', detach);
    stream.stop();
  }
  socket.addEventListener('message', data);
  socket.addEventListener('close', detach);
  return detach;
}
