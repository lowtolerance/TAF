// TAF-Tracker's editable project format. Compile once when binding the bank.
// The page and local mixer can then use their existing PCM sample voices.
// See lowtolerance/TAF-Tracker, song.js for lane definitions and timing.
export const projectLimit = 64*1024;
const rate = 22050;
const tau = Math.PI*2;

export function readProject(bytes) {
  let at = bytes[0]===0xef && bytes[1]===0xbb && bytes[2]===0xbf ? 3 : 0;
  while (at<bytes.length && (bytes[at]===32 || bytes[at]===9 || bytes[at]===10 || bytes[at]===13)) at++;
  if (bytes[at]!==123) return null;
  // MOD titles may also begin with a brace. Leave tagged binary files to
  // the regular loader, even when their title happens to look like JSON.
  const magic = (offset,n)=>String.fromCharCode(...bytes.subarray(offset,offset+n));
  if (magic(44,4)==='SCRM' || /^(?:M\.K\.|M!K!|FLT4|M&K!|CD81|OKTA|OCTA|\dCHN|\d\dC[HN])$/.test(magic(1080,4)))
    return null;
  if (bytes.length>projectLimit) throw RangeError('TAF-Tracker project exceeds 64 KiB');
  let project;
  try {
    project = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  } catch { throw TypeError('Invalid TAF-Tracker JSON'); }
  const {bpm,patterns} = project;
  if (!Number.isInteger(bpm) || bpm<60 || bpm>240)
    throw RangeError('Expected a TAF-Tracker tempo from 60 to 240 BPM');
  if (!Array.isArray(patterns) || !patterns.length || patterns.length>8)
    throw RangeError('Expected one to eight TAF-Tracker patterns');
  for (const pattern of patterns) {
    if (!Array.isArray(pattern) || pattern.length!==256 ||
        !pattern.every(value=>value===null || (Number.isInteger(value) && value>=24 && value<=107)))
      throw TypeError('Expected 32 rows of eight TAF-Tracker pitches or rests');
  }
  return {bpm,patterns,seconds:patterns.length*32*15/bpm};
}

export function renderProject({bpm,patterns,seconds}) {
  const cells = patterns.flat();
  const mix = new Float32Array(Math.round(seconds*rate));
  const step = rate*15/bpm;
  let seed = 11;
  function sample(lane,frequency,t) {
    const phase = frequency*t;
    const angle = phase*tau;
    switch (lane) {
      case 0: return Math.sin(angle);
      case 1: return phase%1<.35 ? .65 : -.35;
      case 2: return phase%1-.5;
      case 3: return Math.sin(angle/2)+Math.sin(angle)*.25;
      case 4: return Math.sin(angle+2*Math.sin(2.01*angle)*Math.exp(-6*t));
      case 5: return Math.sin(tau*(52*t+3*(1-Math.exp(-40*t))))*Math.exp(-12*t);
      default:
        seed = (Math.imul(seed,1664525)+1013904223)>>>0;
        return (seed/2147483648-1)*Math.exp(-(lane===6 ? 18 : 55)*t);
    }
  }
  // Retain fractional row boundaries and the editor's monophonic retrigger
  // rules across pattern boundaries, including its final release ramp.
  for (const [index,pitch] of cells.entries()) {
    if (pitch===null) continue;
    const start = Math.round((index>>3)*step);
    const frequency = 440*2**((pitch-69)/12);
    let rows = 1;
    while (rows<4 && cells[index+8*rows]===null) rows++;
    const frames = Math.min(Math.round(step*rows),mix.length-start);
    for (let i=0;i<frames;i++) {
      const t = i/rate;
      const envelope = Math.min(1,i/40,(frames-i)/100);
      mix[start+i] += sample(index%8,frequency,t)*envelope*Math.exp(-3*t);
    }
  }
  const out = new DataView(new ArrayBuffer(mix.length*2));
  for (let i=0;i<mix.length;i++) out.setInt16(i*2,Math.round(31000*Math.tanh(.38*mix[i])),true);
  return new Uint8Array(out.buffer);
}
