// Opt-in Node host utilities for trusted inputs. The caller supplies bytes,
// never a command, filename, URL or arbitrary tool options.
import childProcess from 'node:child_process';
import {inspectImage} from './vision-image.js';

const limit = 65536;
function validate(signal,timeoutMs) {
  if (signal!==undefined && !(signal instanceof AbortSignal)) throw TypeError('Invalid extraction signal');
  signal?.throwIfAborted();
  if (!Number.isInteger(timeoutMs) || timeoutMs<1 || timeoutMs>60000) throw RangeError('Invalid extraction deadline');
}

function normalize(bytes) {
  let text;
  try { text = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { throw Error('Invalid extraction output'); }
  if (text.length>limit) throw RangeError('Extraction output too large');
  const result = text.replace(/\r\n?|[\f\u2028\u2029]/g,'\n')
    .replace(/[\x00-\x08\x0b\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
  if (!result) throw Error('No text found');
  return result;
}

function extract(tool,args,input,signal,timeoutMs) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const options = {signal,timeout:timeoutMs,killSignal:'SIGKILL',encoding:'buffer',
      windowsHide:true,maxBuffer:4*limit};
    try {
      const child = childProcess.execFile(tool,args,options,(error,bytes)=>{
        // Never echo native diagnostics. They may include private contents.
        if (signal?.aborted) return reject(signal.reason);
        if (error?.code==='ENOENT') return reject(Object.assign(Error('Extraction tool unavailable'),{code:'VISION_MISSING'}));
        if (error?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(RangeError('Extraction output too large'));
        if (error?.killed) return reject(new DOMException('Extraction timeout','TimeoutError'));
        if (error) return reject(Error('Text extraction failed'));
        try { resolve(normalize(bytes)); } catch (e) { reject(e); }
      });
      // Early exit can close stdin before the last write drains.
      child.stdin?.on('error',()=>{});
      child.stdin?.end(input);
    } catch {
      reject(Error('Cannot start extraction'));
    }
  });
}

export async function extractPDF(bytes,{signal,timeoutMs=15000,maxPages=16}={}) {
  validate(signal,timeoutMs);
  if (!Number.isInteger(maxPages) || maxPages<1 || maxPages>32) throw RangeError('Invalid PDF page count');
  if (!(bytes instanceof Uint8Array) || bytes.byteLength>8*1024*1024 ||
      Buffer.from(bytes.subarray(0,5)).toString('latin1')!=='%PDF-') throw TypeError('Expected PDF bytes up to 8 MiB');
  return extract('pdftotext',['-q','-enc','UTF-8','-f','1','-l',String(maxPages),'-','-'],
    Buffer.from(bytes),signal,timeoutMs);
}

export async function readImageText(source,{signal,timeoutMs=15000}={}) {
  validate(signal,timeoutMs);
  const {png} = inspectImage(source);
  return extract('tesseract',['stdin','stdout','-l','eng','--psm','6'],png,signal,timeoutMs);
}
