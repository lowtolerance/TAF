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
