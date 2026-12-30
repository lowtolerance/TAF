// Web Speech has one synthesis queue per page. Never start a second TAF
// turn over the first, even if they came from different caller sessions.
const busy = new WeakSet();
const unavailable = () => new Error('Browser voice unavailable');

function turn(page,signal,prepare) {
  return new Promise((resolve,reject) => {
    signal.throwIfAborted();
    const {document,navigator,speechSynthesis:synth} = page;
    if (document.hidden || navigator.userActivation?.isActive === false ||
        busy.has(page) || synth?.speaking || synth?.pending || synth?.paused)
      throw unavailable();
    let device, finished = false;
    function finish(error,value,stop=false) {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort',cancel);
      page.removeEventListener('pagehide',cancel);
      document.removeEventListener('visibilitychange',visibility);
      device?.detach();
      // Some engines synchronously fire error/end when interrupted.
      if (stop) {
        try { device?.stop(); } catch { /* already closed */ }
      }
      busy.delete(page);
      if (error) reject(error);
      else resolve(value);
    }
    function cancel() { finish(new DOMException('Voice stopped','AbortError'),undefined,true); }
    function visibility() { if (document.hidden) cancel(); }
    busy.add(page);
    try {
      device = prepare(finish);
      signal.addEventListener('abort',cancel,{once:true});
      page.addEventListener('pagehide',cancel);
      document.addEventListener('visibilitychange',visibility);
      if (signal.aborted || document.hidden) return cancel();
      device.start();
    } catch {
      finish(unavailable());
    }
  });
}

export function browserVoice({lang='en-US',allowRemoteRecognition=false}={}) {
  const page = globalThis.window;
  if (!page?.document || !page.navigator) return Object.freeze({});
  const Recognition = page.SpeechRecognition ?? page.webkitSpeechRecognition;
  const {speechSynthesis:synth,SpeechSynthesisUtterance:Utterance} = page;
  const local = allowRemoteRecognition !== true;
  const hooks = {};

  // Feature detection does not start a microphone or install language packs.
  if (typeof Recognition === 'function' && Recognition.prototype &&
      (!local || 'processLocally' in Recognition.prototype)) {
    hooks.recognize = ({signal}) => turn(page,signal,finish => {
      const mic = new Recognition();
      if (local) {
        mic.processLocally = true;
        if (mic.processLocally !== true) throw unavailable();
      }
      mic.lang = lang;
      mic.continuous = false;
      mic.interimResults = false;
      mic.maxAlternatives = 1;
      mic.onresult = event => {
        const result = event.results?.[event.resultIndex ?? 0];
        if (!result?.isFinal) return;
        const text = result[0]?.transcript;
        const valid = typeof text === 'string' && text.trim();
        finish(valid ? null : unavailable(),text,true);
      };
      mic.onerror = mic.onnomatch = () => finish(unavailable(),undefined,true);
      mic.onend = () => finish(unavailable());
      return {
        start() { mic.start(); },
        stop() { mic.abort(); },
        detach() { mic.onresult = mic.onerror = mic.onnomatch = mic.onend = null; }
      };
    });
  }

  if (typeof Utterance === 'function' && typeof synth?.getVoices === 'function' &&
      typeof synth.speak === 'function' && typeof synth.cancel === 'function') {
    hooks.speak = (text,{signal}) => turn(page,signal,finish => {
      // Query on every request. A browser can populate voices asynchronously.
      const voices = synth.getVoices().filter(v => v.localService === true);
      const tag = lang.toLowerCase();
      const voice = voices.find(v => v.lang.toLowerCase() === tag) ??
        voices.find(v => v.lang.toLowerCase().split('-')[0] === tag.split('-')[0]);
      if (!voice || typeof text !== 'string' || !text.trim()) throw unavailable();
      // Treat even a reply containing speech markup as ordinary text.
      const line = new Utterance(text.replaceAll('<',' '));
      line.voice = voice;
      if (line.voice !== voice) throw unavailable();
      line.lang = voice.lang;
      line.onend = () => finish();
      line.onerror = () => finish(unavailable());
      return {
        start() { synth.speak(line); },
        stop() {
          // cancel() would also drain a second application's queued speech.
          if (!(synth.speaking && synth.pending)) synth.cancel();
        },
        detach() { line.onend = line.onerror = null; }
      };
    });
  }
  return Object.freeze(hooks);
}
