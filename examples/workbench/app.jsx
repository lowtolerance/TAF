import {
  interfaceTheme,
  Button, Column, Container, FocusScope, Panel, Row, Status, Text, matchesSize, runView, themes,
  createContext, useContext, useEffect, useMemo, useReducer, useRef, useState,
} from '@lowtolerance/taf';
import {createLocale} from '@lowtolerance/taf/locale';
import en from './locales/en.json' with {type:'json'};
import es from './locales/es.json' with {type:'json'};

const liveClock = {now:() => performance.now(), setInterval:(fn,ms)=>setInterval(fn,ms), clearInterval:id=>clearInterval(id)};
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

function Timer({name, text}) {
  const {running, elapsed, toggle, reset} = useStopwatch();
  const task = text('workbench.'+name.toLowerCase());
  const action = text(running ? 'workbench.pause' : elapsed ? 'workbench.resume' : 'workbench.start');
  const state = text(running ? 'workbench.running' : elapsed ? 'workbench.paused' : 'workbench.ready');
  const display = time(elapsed);
  return (
    <FocusScope id={name} as="row" arrows="horizontal" h={1} gap={1}>
      <Text grow={1} fg={15}>{task}</Text>
      <Text w={8} fg={running ? 10 : 11}>{display}</Text>
      <Text w={12} hidden responsive={showState} fg={running ? 10 : 7}>{'  '+state}</Text>
      <Row w={20} gap={1}>
        <Button id={name+'-run'} autoFocus={name === 'Design'} grow={1}
          accessibleLabel={text('workbench.timerAction',{action,task})}
          accessibleDescription={state}
          onActivate={toggle}>{action}</Button>
        <Button id={name+'-reset'} accessibleLabel={text('workbench.resetTask',{task})}
          accessibleDescription={text('workbench.resetHint')} onActivate={reset}>{text('workbench.reset')}</Button>
      </Row>
    </FocusScope>
  );
}

// Keep the state column and its heading in sync across all timer rows.
const showState = {roomy:{hidden:false}};
const sizes = {roomy:{minCols:64,minRows:19}};

function TimerList({text, children}) {
  return (
    <Column h={7}>
      <Row h={1} gap={1} fg={14}>
        <Text grow={1}>{text('workbench.task')}</Text>
        <Text w={8}>{text('workbench.elapsed')}</Text>
        <Text w={12} hidden responsive={showState}>{'  '+text('workbench.state')}</Text>
        <Text w={20}>{text('workbench.actions')}</Text>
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

export function Workbench({theme, cols, rows, exit, clock = liveClock, locale, plain = false}) {
  const [tasks, change] = useReducer(changeTasks, ['Design','Build']);
  const {text} = useMemo(() => createLocale({locale,catalogs:{en,es}}),[locale]);
  const language = text('workbench.language');
  const title = text('workbench.title');
  const Frame = plain ? Column : Panel;
  const review = tasks.includes('Review');
  const small = !matchesSize({cols,rows},{minCols:40,minRows:14});
  const height = matchesSize({cols,rows},sizes.roomy) ? 19 : 14;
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
      <Container theme={theme} center w={small ? 0 : Math.min(74,cols)} h={height} breakpoints={sizes}>
        <Frame language={language} {...(plain ? {} : {kind:'double',title})} fg={14}
          grow={1} onKey={shortcuts}>
          {plain && <Text h={1}>{title}</Text>}
          <Column grow={1} responsive={{roomy:{padding:1}}} fg={7}>
            <FocusScope id="tools" as="row" arrows="horizontal" h={1} gap={1}>
              <Button id="reverse" accessibleDescription={text('workbench.reverseHint')}
                onActivate={() => change('reverse')}>{text('workbench.reverse')}</Button>
              <Button id="review" accessibleDescription={text(review ? 'workbench.dropHint' : 'workbench.addHint')}
                onActivate={() => change('review')}>
                {text(review ? 'workbench.drop' : 'workbench.add')}
              </Button>
              <Button id="quit" accessibleDescription={text('workbench.quitHint')}
                onActivate={() => exit()}>{text('workbench.quit')}</Button>
            </FocusScope>
            <Text h={1} />
            <TimerList text={text}>
              {tasks.map(name => <Timer key={name} name={name} text={text} />)}
            </TimerList>
            <Column grow={1}>
              <Text fg={11} hidden responsive={showState}>{text(review ? 'workbench.withReview' : 'workbench.withoutReview')}</Text>
            </Column>
            <Text fg={11}>{text('workbench.shortcuts')}</Text>
            <Status>{text('workbench.navigation')}</Status>
          </Column>
        </Frame>
      </Container>
      {small && <Text language={language}>{text('workbench.resize')}</Text>}
    </Clock.Provider>
  );
}

export default function workbench(ui, clock) {
  return runView(ui, ctx => <Workbench theme={interfaceTheme(ui.capabilities)} clock={clock} cols={ctx.cols} rows={ctx.rows} exit={ctx.exit}
    locale={ui.services.locale} plain={ui.capabilities?.plain || ui.services.plain === true} />, {
    pointer:true, theme:themes.ocean,
    onKey({key}, {exit}) { if (key.name === 'escape') exit(); },
  });
}
