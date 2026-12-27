// Exercise the packed JSX runtime with only ES2022 types.
import {
  createContext, createView, FocusScope, Button, useReducer, useMemo, useRef,
  useEffect, useState, useContext, type ComponentInspection, type Tree,
} from '@lowtolerance/taf';
import { Screen } from '@lowtolerance/taf/term/screen';

const Step = createContext(1);
let disposed = false;
function Group({children}:{children:Tree}) {
  return <FocusScope id="controls" arrows="horizontal" as="row">{children}</FocusScope>;
}
function Counter() {
  const step = useContext(Step);
  const [value,send] = useReducer((n:number, delta:number) => n+delta, '2', Number);
  const [show,set] = useState(() => true);
  const latest = useRef(value);
  const label = useMemo(() => String(value), [value]);
  useEffect(() => { latest.current = value; },[value]);
  useEffect(() => () => { disposed = latest.current === 5; },[]);
  return <Group>
    <Button id="toggle" onActivate={() => set(prev => !prev)}>Show</Button>
    <Button id="add" autoFocus onActivate={() => send(step)}>{show && label}</Button>
  </Group>;
}
let report:ComponentInspection | undefined;
const view = createView({onInspect(info) { report = info; }});
const screen = new Screen(40,4);
const tree = <Step.Provider value={3}><Counter /></Step.Provider>;
view.draw(screen,tree);
await view.dispatch({name:'enter'});
view.draw(screen,tree);
if (!screen.ch.join('').includes('5') || report?.focusIndex !== 1 ||
    !view.inspect().components.find(c=>c.name === 'Counter')?.hooks.includes('useState'))
  throw Error('Packed component did not update');
await view.dispatch({name:'left'});
if (view.focused !== 'toggle') throw Error('Packed scope navigation failed');
view.dispose();
if (!disposed) throw Error('Packed component cleanup missing');

export function Invalid() {
  const [,set] = useState(1);
  // @ts-expect-error A setter preserves its instance type.
  set('1');
  // @ts-expect-error No promises from effect setup.
  useEffect(async () => {}, []);
  // @ts-expect-error Provider type comes from the context.
  const provider = <Step.Provider value="1" />;
  // @ts-expect-error Scope needs a stable id.
  const scope = <FocusScope />;
}

// Locales and the reader must also work with ES-only types in both transforms.
import { LocaleProvider, LocalizedText, useLocale } from '@lowtolerance/taf';
import { createLocale } from '@lowtolerance/taf/locale';
import { parseLocalePack } from '@lowtolerance/taf/locale-packs';
import { createReader } from '@lowtolerance/taf/ui/semantics';

const es = parseLocalePack('{"mail.open":"Abrir {name}"}',{locale:'es'});
const locale = createLocale({locale:'es',catalogs:{es}});
function Open() {
  return <column language={useLocale().locale}>
    <LocalizedText message="mail.open" values={{name:'correo'}} maxCells={5} encoding="cp437" />
    <button accessibleDescription="Leer mensaje">Ir</button>
  </column>;
}
const read = createReader();
let transcript = '';
const translated = createView({onSemantics(items) { transcript = read(items).text; }});
translated.draw(screen,<LocaleProvider value={locale}><Open /></LocaleProvider>);
if (!transcript.includes('Abrir correo') || !transcript.includes('Leer mensaje'))
  throw Error('Packed locale or semantic output missing');
translated.dispose();

// A core-only install runs the same controls on a silent host.
import { AudioProvider, AudioCue, AudioControls, TrackerPosition,
  useAudio, useCue, type AudioState } from '@lowtolerance/taf';
import { createAudio } from '@lowtolerance/taf/audio';

function Player() {
  const [state,setState] = useState<AudioState>('stopped');
  const audio = useAudio();
  const cue = useCue('track',{channel:'music',state});
  return <column>
    <AudioCue asset="click" channel="effects" state={state} />
    <AudioControls id="deck" state={state} onChange={setState} />
    <TrackerPosition position={cue?.position} fallback={audio.supported ? 'Ready' : 'Silent'} />
  </column>;
}
const player = createView();
const deck = <AudioProvider value={createAudio()}><Player /></AudioProvider>;
player.draw(screen,deck);
await player.dispatch({name:'enter'});
screen.clear();
player.draw(screen,deck);
if (!/Pause.*Silent/.test(screen.ch.join(''))) throw Error('Packed silent transport failed');
player.dispose();

// The published surface of W9b also works with core alone.
import { Animate, Sprite, TimelineControls, composeTimeline, decodeFrames,
  ease, frameTrack, particleFrames, type TimelineCue } from '@lowtolerance/taf';
const sheet = decodeFrames({version:1,kind:'ansi',cols:1,rows:1,
  frames:[{durationMs:100,data:'X'},{durationMs:150,data:'\x1b[93mY'}]});
const sparkle = particleFrames({cols:4,rows:1,count:2,steps:2,seed:42});
const passage = composeTimeline({id:'scene',children:[
  {target:'boat',property:'x',durationMs:250,
    keyframes:[{atMs:0,value:0,easing:'easeInCubic'},{atMs:250,value:4}]},
  frameTrack('boat',sheet),
]});
let at = -1, time = 0;
const live = createView({now:()=>time,motion:{profile:true}});
const scene = <column>
  <Animate id="demo" steps={[passage]} markers={[{name:'hit',atMs:100}]}
    audio={createAudio()} cues={[{name:'hit',asset:'hat'}]} onCue={(cue:TimelineCue)=>{ at=cue.atMs; }}>
    <Sprite id="boat" sequence={sheet} autoplay={false} w={9} />
    <Sprite id="sky" sequence={sparkle} transparentSpaces decorative />
  </Animate>
  <TimelineControls motion={live.motion} id="demo-controls" timeline="demo" />
</column>;
live.draw(screen,scene);
time = 100;
screen.clear();
live.draw(screen,scene);
if (at !== 100 || ease('hold',0.5) !== 0 || live.motion.inspect()[0].tracks !== 2 ||
    !screen.ch.includes('Y')) throw Error('Packed animation playback failed');
live.dispose();

// Routes and Link are also available without DOM or Node ambient types.
import {createNavigation} from '@lowtolerance/taf/ui/routes';
import {Link} from '@lowtolerance/taf/ui/link';
const navigation = createNavigation({authorize:()=>true,dispatch:()=>true});
navigation.register({name:'read',path:'/read/:id'});
const links = createView();
links.draw(screen,<Link id="manual" navigation={navigation} to="/read/Manual"
  onError={error=>{throw error;}}>Read</Link>);
await links.dispatch({name:'enter'});
if (navigation.current?.path!=='/read/manual') throw Error('Packed link did not navigate');
links.dispose();

import {ScrollView, RichText, CommandBar, Dialog, createScrollReader} from '@lowtolerance/taf';
import {createCommands} from '@lowtolerance/taf/ui/commands';
const log = createScrollReader('packed reader');
const commands = createCommands([{id:'app.help',label:'Help',key:'h',run(){}}]);
const widgets = createView();
widgets.draw(screen,<layer w={40} h={4}>
  <RichText w={40} h={1} format="markdown">**Dispatch**</RichText>
  <ScrollView id="log" reader={log} y={1} w={40} h={2} scrollbar />
  <CommandBar id="cmd" commands={commands} y={3} w={40} onMore={()=>{}} />
  <Dialog id="help" open={false} title="Help" onDismiss={()=>{}} />
</layer>);
if (!screen.ch.join('').includes('packed reader')) throw Error('Packed reader failed');
widgets.dispose();

import {AppShell, DataGrid, createDataGrid, TreeView, createTreeView, SplitPane} from '@lowtolerance/taf';
const harbor = createDataGrid({rowKey:'id',columns:[{key:'name',label:'Name'}],rows:[{id:1,name:'Ferry'}]});
const ports = createTreeView([{id:'dock',label:'Dock'}]);
const office = createView();
office.draw(screen,<AppShell id="office" w={40} h={4} minSide={8} sideWidth={10}
  onResize={()=>{}} sidebar={bounds=><TreeView {...bounds} id="tree" tree={ports} />}>
  {bounds=><DataGrid {...bounds} grid={harbor} id="fleet" resizable onSelect={({id})=>{String(id);}} />}
</AppShell>);
if (!screen.ch.join('').includes('Ferry')) throw Error('Packed grid missing');
office.draw(screen,<SplitPane id="horizontal" axis="rows" size={1} w={40} h={4} onResize={()=>{}}>
  <text>Header</text><text>Footer</text>
</SplitPane>);
office.dispose();

import {Chart, Sparkline, Meter, Waveform} from '@lowtolerance/taf';
const plots = createView();
const plotScreen = new Screen(60,16);
plots.draw(plotScreen,<column w={60} h={16}>
  <Chart type="line" title="Peak" labels={['A','B','C']} series={[{values:[0,null,7]}]} w={60} h={9} />
  <Sparkline values={[3,2,1]} w={60} />
  <Meter value={30} max={100} w={60} />
  <Waveform samples={Float32Array.of(-1,0,1)} w={60} h={5} />
</column>);
if (!plotScreen.ch.join('').includes('Peak')) throw Error('Packed chart missing');
plots.dispose();

import {MessageFeed,PresenceList,NotificationCenter,SpectatorView,createMessageFeed,createNotificationCenter} from '@lowtolerance/taf';
const messages=createMessageFeed(), inbox=createNotificationCenter({now:()=>1});
messages.append({user:'Lee',text:'First message'});
inbox.push({user:'Lee',app:'chat',text:'Hello',expiresAt:10});
const social=createView();
social.draw(plotScreen,<column w={60} h={16}>
  <MessageFeed id="chat" feed={messages} w={60} h={4}/>
  <PresenceList id="online" source={{snapshot:()=>[{user:'Lee',app:'chat'}]}} w={60} h={3}/>
  <NotificationCenter id="notices" center={inbox} w={60} h={3}/>
  <SpectatorView w={60} h={6} view={{read:()=>({mode:'pip',lines:['Public score']})}}/>
</column>);
if (!plotScreen.ch.join('').includes('Public score')) throw Error('Packed spectator missing');
social.dispose();

import {GameViewport,GameHUD,DialogueBox,Cutscene,createTilemap} from '@lowtolerance/taf';
const level=createTilemap({cols:1,rows:1,width:1,height:1,tiles:sheet.frames});
const gameView=createView();
gameView.draw(plotScreen,<layer w={32} h={10}>
  <GameViewport id="world" map={level} w={20} h={4} accessibleLabel="World" onPick={hit=>{void hit.sprite;}} />
  <GameHUD y={4} w={30} stats={[{name:'HP',value:9,max:10}]}/>
  <DialogueBox y={5} w={30} h={3} speaker="Pilot" text="Ready"/>
  <Cutscene id="intro" y={8} sequence={sheet} accessibleLabel="Launch"/>
</layer>);
gameView.dispose();
