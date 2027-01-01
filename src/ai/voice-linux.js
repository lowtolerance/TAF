import {execFile} from 'node:child_process';
import {whisper} from './voice-local.js';

// Local interactive desktops only. All device names are fixed. Keep the
// caller's text out of the command line, temporary files and diagnostics.
function audio(args,input,signal) {
  signal.throwIfAborted();
  if (process.platform!=='linux') throw new Error('Linux desktop required');
  return new Promise((resolve,reject)=>{
    const child = execFile('ffmpeg',['-nostdin','-v','error',...args],{
      signal,encoding:'buffer',maxBuffer:8*1024*1024,timeout:60000
    },(error,bytes)=>{
      if (signal.aborted) reject(signal.reason);
      else if (error) reject(new Error('Linux speech unavailable'));
      else resolve(bytes);
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(input);
  });
}

const format = ['-ac','1','-ar','16000','-c:a','pcm_s16le'];

export function linuxVoice({port,seconds=5,capture,play}={}) {
  if (!Number.isInteger(seconds) || seconds<1 || seconds>30) throw RangeError('Invalid recording length');
  if (play!==undefined && typeof play!=='function') throw TypeError('Expected a playback binding');
  const record = ({signal})=>audio(['-f','alsa','-i','default','-t',String(seconds),
    ...format,'-f','wav','pipe:1'],undefined,signal);
  return Object.freeze({
    recognize:whisper({capture:capture===undefined ? record : capture,port}),
    async speak(text,{signal}) {
      signal.throwIfAborted();
      if (typeof text!=='string' || text.length>8192) throw TypeError('Invalid speech text');
      // Only these literal English characters may enter the fixed filter.
      const words = text.replace(/[^A-Za-z0-9 .,!?-]/gu,' ').replace(/ +/g,' ').trim();
      if (!/[A-Za-z0-9]/.test(words)) throw TypeError('No English speech text');
      const graph = "flite=text='"+words+"':voice=slt";
      const output = play ? ['-f','wav','pipe:1'] : ['-f','alsa','default'];
      const wave = await audio(['-filter_complex_script','pipe:0',...format,...output],graph,signal);
      signal.throwIfAborted();
      if (play) {
        // FFmpeg writes unknown RIFF and data lengths to a non-seekable pipe.
        const data = wave.indexOf('data',12);
        if (wave.toString('ascii',0,4)!=='RIFF' || data<36 || data+8>=wave.length)
          throw new Error('No speech audio');
        wave.writeUInt32LE(wave.length-8,4);
        wave.writeUInt32LE(wave.length-data-8,data+4);
        await play(wave,{signal});
        signal.throwIfAborted();
      }
    }
  });
}
