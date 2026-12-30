import {
  AudioProvider, AudioControls, AudioCue, TrackerPosition, useAudio, useCue,
  useState, useRef, useEffect, runView, themes,
} from '@lowtolerance/taf';
export {sounds} from './probe.js';

// The view clock works even without the optional engine. Its only job is
// to display the known timing of this test pattern on a silent terminal.
function useTransport() {
  const [state,setState] = useState('stopped');
  const time = useRef({base:0,start:0});
  function elapsed() {
    return time.current.base+(state==='playing' ? performance.now()-time.current.start : 0);
  }
  function change(next) {
    time.current = {base:next==='stopped' ? 0 : elapsed(),start:performance.now()};
    setState(next);
  }
  return {state,change,row:Math.floor(elapsed()/120)%64};
}

export function Soundcheck({exit,cols,rows,plain}) {
  const audio = useAudio();
  const {state,change,row} = useTransport();
  const cue = useCue('probe',{state,channel:'music'});
  const [count,setCount] = useState(0);
  const [level,setLevel] = useState(100);
  const [muted,setMuted] = useState(false);
  const position = cue?.position ?? {order:0,pattern:0,row};
  const current = position.row;
  const output = muted ? 'Muted' : audio.supports('music') ? 'Sound on' : 'Silent';
  const active = state==='playing' && current%4<2 ? Math.floor(current/4)%4 : -1;
  const [,redraw] = useState(0);
  useEffect(() => {
    if (plain) return;
    let supported = audio.supports('music');
    const timer = setInterval(() => {
      const next = audio.supports('music');
      if (state==='playing' || next!==supported) redraw(n=>n+1);
      supported = next;
    },state==='playing' ? 100 : 500);
    return () => clearInterval(timer);
  },[state,plain,audio]);
  function volume(delta) {
    const next = Math.min(100,Math.max(0,level+delta));
    audio.setLevel('music',next/100);
    setLevel(next);
  }
  function mute() {
    audio.mute(!muted);
    setMuted(!muted);
  }
  function test() { setCount(n=>n+1); }
  function shortcuts(event) {
    const {key} = event;
    if (event.defaultPrevented || key.ctrl || key.alt || key.name!=='char') return;
    switch (key.ch.toLowerCase()) {
      case 'p': change(state==='playing' ? 'paused' : 'playing'); break;
      case 's': change('stopped'); break;
      case 't': test(); break;
      case 'm': mute(); break;
      case '-': volume(-10); break;
      case '+': volume(10); break;
      case 'q': exit(); break;
      default: return;
    }
    event.preventDefault();
  }
  const Frame = plain ? 'column' : 'box';
  const display = cols<40 || rows<14
    ? <status onKey={shortcuts}>Resize to 40x14 or Esc</status>
    : <Frame {...(plain ? {} : {title:'TAF  /  SOUNDCHECK',kind:'double',fg:11,center:true})}
    w={Math.min(52,cols)} h={14} onKey={shortcuts} language="en">
    <column h={12}>
      <text fg={15}>Channel test   MOD / 4 channels</text>
      <TrackerPosition position={position} fg={14} />
      <text decorative fg={8}>{'     '+Array.from({length:16},(_,i)=>i===current%16?'v ':'  ').join('')}</text>
      {[0,1,2,3].map(ch=><text key={ch} decorative fg={active===ch ? 14 : 7}>
        {'CH'+(ch+1)+'  '+Array.from({length:16},(_,i)=>i===ch*4?'# ':'. ').join('')}
      </text>)}
      <AudioControls id="transport" state={state} onChange={change} autoFocus />
      <row gap={1} h={1}>
        <button id="down" accessibleLabel="Lower music volume" onActivate={()=>volume(-10)}>-</button>
        <button id="up" accessibleLabel="Raise music volume" onActivate={()=>volume(10)}>+</button>
        <button id="mute" onActivate={mute}>{muted?'Unmute':'Mute'}</button>
        <button id="effect" onActivate={test}>Test</button>
      </row>
      <status>{state+' / '+output+' / '+level+'% / Test '+count}</status>
      <text>P Play/Pause   S Stop   M Mute</text>
      <text>T Test   +/- Music   Esc Exit</text>
    </column>
  </Frame>;
  // Keep the effect at a stable location so resizing cannot replay it.
  return <>
    {count>0 && <AudioCue asset="test" channel="effects" revision={count} />}
    {display}
  </>;
}

export default function soundcheck(ui) {
  return runView(ui,({exit})=>
    <AudioProvider value={ui.services.audio}>
      <Soundcheck cols={ui.cols} rows={ui.rows} plain={ui.services.plain} exit={exit} />
    </AudioProvider>,
  {pointer:true,theme:themes.contrast,onKey({key},{exit}) { if (key.name==='escape') exit(); }});
}
