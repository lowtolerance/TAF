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
