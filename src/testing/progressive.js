import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {decodeCP437} from '../term/cp437.js';
import {Canvas,Painter} from '../term/painter.js';
import {paint} from '../term/mci.js';
import {presentationTier} from '../ui/progressive.js';
import {assertCleanCapture} from './budgets.js';
import {runCapture,validateStep} from './capture.js';
import {assertAccessible} from './compare.js';

const sizes = [[80,25],[40,14],[20,8]];
const profiles = {
  plain:'ansi', ansi16:'ansi', indexed256:'modern', truecolor:'modern',
  denied:'web', graphics:'web', withdrawal:'web',
};
const hash = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const rowsOf = ({ch,cols,rows})=>Array.from({length:rows},(_,y)=>
  ch.slice(y*cols,(y+1)*cols).join('')).join('\n');

function requireRule(ok,rule) {
  if (!ok) throw Error(rule);
}

// Check authored colors before the renderer can silently approximate them.
// -1 is terminal default. RGB is tagged above the indexed range.
function palette(frame,tier,wire) {
  const classic = tier==='ansi16';
  for (const channel of ['fg','bg']) {
    const limit = classic ? (channel==='fg' ? 15 : 7) : 255;
    requireRule(frame[channel].every(c=>Number.isInteger(c) && c>=-1 &&
      (c<=limit || (tier!=='indexed256' && !classic && c>=0x1000000 && c<=0x1ffffff))),
    'invalid '+channel+' palette');
  }
  if (!classic && tier!=='indexed256') return;
  for (const [,params] of wire.matchAll(/\x1b\[([\d;]*)m/g)) {
    const codes = params.split(';').map(Number);
    for (let i=0;i<codes.length;i++) {
      const n = codes[i];
      if (n===38 || n===48) {
        requireRule(!classic && codes[++i]===5 && codes[++i]<=255,'extended wire color');
      } else requireRule(!classic || n<100 || n>107,'bright wire background');
    }
  }
}

// One emulated screen per script. Apply only the bytes since the last input
// boundary so stale words earlier in the transcript cannot satisfy a check.
function reader(tier,cols,rows) {
  const painter = tier==='ansi16' && new Painter(new Canvas(cols,rows),{height:rows,classic:true,ice:false});
  return (frame,wireBase64)=>{
    const bytes = Buffer.from(wireBase64,'base64');
    const wire = painter || tier==='plain' ? decodeCP437(bytes) : bytes.toString('utf8');
    if (tier==='plain') {
      requireRule(!wire.includes('\x1b') && !wire.includes('No text description for this view.'),'plain output');
      return wire;
    }
    palette(frame,tier,wire);
    if (!painter) return rowsOf(frame);
    paint(painter,wire,{mode:'none',ansi:true});
    const {ch} = painter.target;
    requireRule(!ch.some((c,i)=>c==='?' && frame.ch[i]!=='?'),'CP437 substitution');
    return rowsOf(painter.target);
  };
}

// Compare behavior, never colors, artwork, coordinates or screenshot scores.
// Retain only fixed-size fingerprints for the reference checkpoints.
function behavior(semantics,exited) {
  const controls = semantics.filter(s=>s.focusOrder || s.actions.length || s.disabled);
  const content = semantics.filter(s=>s.label || s.value!==undefined || s.description || s.focusOrder);
  return {controls:hash([controls,exited]),content:hash([content,exited])};
}

export async function assertProgressiveApp(app,options={}) {
  if (!options || typeof options!=='object' || Array.isArray(options) ||
      Reflect.ownKeys(options).some(k=>!['steps','check','withdrawAfter','requirePixels','expectedResult'].includes(k)))
    throw TypeError('Unknown progressive check option');
  const {steps=[],withdrawAfter=0,requirePixels=false,check} = options;
  if (!Array.isArray(steps) || steps.length>1023 || !Number.isInteger(withdrawAfter) ||
      withdrawAfter<0 || withdrawAfter>steps.length || typeof requirePixels!=='boolean' ||
      (check!==undefined && typeof check!=='function'))
    throw TypeError('Expected a keyboard script, withdrawal boundary and optional checkpoint check');
  for (const step of steps) {
    validateStep(step,{});
    if (!('key' in step || 'advance' in step)) throw TypeError('Use key or advance for parity');
  }
  const runs = [], controls = [];
  let reference;
  for (const [cols,rows] of sizes) {
    const content = [];
    for (const [scenario,profile] of Object.entries(profiles)) {
      const plain = scenario==='plain', withdraw = scenario==='withdrawal';
      const grant = withdraw || scenario==='graphics';
      const read = reader(scenario,cols,rows);
      let wire, previous, revoked = false, pixels = false, step = 0;
      const host = {open(transport) {
        wire = transport;
        if (scenario==='indexed256') wire.caps.color = 256;
        if (grant) wire.pixels = {width:8,height:16};
      }};
      try {
        const settings = {profile,cols,rows,plain,seed:42,reducedMotion:true};
        const capture = await runCapture(app,settings,({frame,semantics,exited,capabilities:caps,wireBase64},i)=>{
          step = i-Number(revoked);
          const tier = plain ? 'plain' : grant && !revoked ? 'graphics' :
            profile==='web' ? 'truecolor' : scenario;
          requireRule((caps.plain ? 'plain' : presentationTier(caps,caps.graphicsMode))===tier,'host tier');
          requireRule(frame.cols===cols && frame.rows===rows,'geometry');
          assertAccessible({semantics});
          const text = read(frame,wireBase64);
          if (!plain || !i) requireRule(text.trim(),'empty presentation');
          if (frame.images?.length) {
            requireRule(tier==='graphics','ungranted pixels');
            pixels = true;
          }
          if (revoked && step===withdrawAfter) requireRule(previous!==frame,'missing fallback redraw');
          const state = behavior(semantics,exited);
          if (plain && cols===80) controls.push(state.controls);
          if (plain) content.push(state.content);
          requireRule(controls[step]===state.controls,'controls, focus or exit');
          requireRule(content[step]===state.content,'semantic state');
          if (check) {
            const result = check({scenario,tier,cols,rows,step,exited,text,semantics,frame,wireBase64});
            if (typeof result?.then==='function') {
              Promise.resolve(result).catch(()=>{});
              throw TypeError('Use a synchronous checkpoint check');
            }
          }
          if (withdraw && !revoked && step===withdrawAfter) {
            requireRule(!exited,'withdraw before exit');
            if (requirePixels) requireRule(frame.images?.length,'no pixels at withdrawal');
            previous = frame;
            revoked = true;
            delete wire.pixels;
            return {resize:[cols,rows]};
          }
          return steps[step];
        },host);
        assertCleanCapture(capture);
        if (!runs.length) reference = capture.result;
        requireRule(isDeepStrictEqual(reference,capture.result),'exit result');
        if ('expectedResult' in options)
          requireRule(capture.exited && isDeepStrictEqual(capture.result,options.expectedResult),'expected exit result');
        if (requirePixels && grant) requireRule(pixels,'missing granted pixels');
        runs.push({scenario,cols,rows,checkpoints:steps.length+1+Number(revoked),pixels,
          wireBytes:Buffer.byteLength(capture.wireBase64,'base64')});
      } catch (cause) {
        const where = {scenario,cols,rows,step};
        throw Object.assign(Error('Progressive check failed at '+scenario+' '+cols+'x'+rows+' step '+step+
          ': '+cause?.message,{cause}),{code:'TAF_PROGRESSIVE',where});
      }
    }
  }
  return {runs};
}
