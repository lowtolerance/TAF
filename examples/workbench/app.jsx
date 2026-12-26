import {
  Button, Column, FocusScope, Panel, Row, Status, Text, runView, themes,
  createContext, useContext, useEffect, useReducer, useRef, useState,
} from '@lowtolerance/taf';

const liveClock = {now:() => performance.now(), setInterval, clearInterval};
const Clock = createContext(liveClock);

// Each call owns one stopwatch. An interval requests a fresh reading. The
// elapsed time comes from the clock, even if a slow terminal skips frames.
function useStopwatch() {
  const clock = useContext(Clock);
  const origin = useRef(0);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!running) return;
    const handle = clock.setInterval(() => setElapsed(clock.now()-origin.current), 1000);
    return () => clock.clearInterval(handle);
  }, [clock, running]);

  function toggle() {
    if (running) setElapsed(clock.now()-origin.current);
    else origin.current = clock.now()-elapsed;
    setRunning(!running);
  }
  function reset() {
    setRunning(false);
    setElapsed(0);
  }
  return {running, elapsed, toggle, reset};
}

function time(ms) {
  const seconds = Math.floor(ms/1000);
  const pair = n => String(Math.floor(n)).padStart(2,'0');
  return [pair(seconds/3600), pair(seconds/60 % 60), pair(seconds % 60)].join(':');
}

function Timer({name, compact}) {
  const {running, elapsed, toggle, reset} = useStopwatch();
  const action = running ? 'Pause' : elapsed ? 'Resume' : 'Start';
  return (
    <FocusScope id={name} as="row" arrows="horizontal" h={1} gap={1}>
      <Text grow={1} fg={15}>{name}</Text>
      <Text w={8} fg={running ? 10 : 11}>{time(elapsed)}</Text>
      {!compact && <Text w={12} fg={running ? 10 : 7}>
        {running ? '  Running' : elapsed ? '  Paused' : '  Ready'}
      </Text>}
      <Button id={name+'-run'} autoFocus={name === 'Design'} w={10}
        accessibleLabel={action+' '+name} onActivate={toggle}>{action}</Button>
      <Button id={name+'-reset'} accessibleLabel={'Reset '+name} onActivate={reset}>Reset</Button>
    </FocusScope>
  );
}

function TimerList({compact, children}) {
  return (
    <Column h={7}>
      <Row h={1} gap={1} fg={14}>
        <Text grow={1}>TASK</Text>
        <Text w={8}>ELAPSED</Text>
        {!compact && <Text w={12}>  STATE</Text>}
        <Text w={20}>ACTIONS</Text>
      </Row>
      <Text h={1} />
      <Column gap={1} h={5}>{children}</Column>
    </Column>
  );
}

function changeTasks(tasks, action) {
  if (action === 'reverse') return [...tasks].reverse();
  return tasks.includes('Review') ? tasks.filter(name => name !== 'Review') : [...tasks,'Review'];
}

export function Workbench({cols, rows, exit, clock = liveClock}) {
  const [tasks, change] = useReducer(changeTasks, ['Design','Build']);
  const review = tasks.includes('Review');
  const compact = cols < 64 || rows < 19;
  const small = cols < 40 || rows < 14;
  function shortcuts(event) {
    const {key} = event;
    if (key.name !== 'char' || key.ctrl || key.alt || event.defaultPrevented) return;
    const ch = key.ch.toLowerCase();
    if (ch !== 'r' && ch !== 'a') return;
    event.preventDefault();
    change(ch === 'r' ? 'reverse' : 'review');
  }

  // Keep the same children mounted across resizes, even below the minimum.
  return (
    <Clock.Provider value={clock}>
      <Panel center kind="double" title="WORKBENCH   /   SESSION TIMERS" fg={14}
        w={small ? 0 : Math.min(74,cols)} h={compact ? 14 : 19} onKey={shortcuts}>
        <Column padding={compact ? 0 : 1} fg={7}>
          <FocusScope id="tools" as="row" arrows="horizontal" h={1} gap={1}>
            <Button id="reverse" onActivate={() => change('reverse')}>Reverse</Button>
            <Button id="review" onActivate={() => change('review')}>
              {review ? 'Drop Review' : 'Add Review'}
            </Button>
            <Button id="quit" onActivate={() => exit()}>Quit</Button>
          </FocusScope>
          <Text h={1} />
          <TimerList compact={compact}>
            {tasks.map(name => <Timer key={name} name={name} compact={compact} />)}
          </TimerList>
          <Text grow={1} fg={11}>{!compact && (review
            ? 'Drop Review to clear its timer. The others keep their time.'
            : 'Start a timer, then reverse the rows. Time follows the task.')}</Text>
          <Text fg={11}>R reverse   A toggle Review   Esc quit</Text>
          <Status>Tab move   Left/Right   Enter select</Status>
        </Column>
      </Panel>
      {small && <Text>Esc or resize to 40x14</Text>}
    </Clock.Provider>
  );
}

export default function workbench(ui, clock) {
  return runView(ui, ctx => <Workbench clock={clock} cols={ctx.cols} rows={ctx.rows} exit={ctx.exit} />, {
    pointer:true, theme:themes.ocean,
    onKey({key}, {exit}) { if (key.name === 'escape') exit(); },
  });
}
