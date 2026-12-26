import { runView, confirm } from '@lowtolerance/taf';

const tabs = ['All', 'Open', 'Done'];
const active = {fg:0, bg:6};
const starter = ['Pick a station', 'Tune the receiver', 'Log the signal', 'Share the recording'];

// One independent, in-memory checklist per visit. The host still owns storage.
export function checklist(ui) {
  const tasks = starter.map((title, i) => ({title, done:i === 0}));
  let filter = 0, index = 0, draft = '', first = false;
  const visible = () => tasks.filter(task => filter === 0 || task.done === (filter === 2));

  function add() {
    if (!draft.trim()) return;
    const task = {title:draft.trim(), done:false};
    if (first) tasks.unshift(task);
    else tasks.push(task);
    draft = '';
    if (filter === 2) filter = 0;
    index = visible().indexOf(task);
  }

  return runView(ui, ({cols, rows, focus}) => {
    if (cols < 52 || rows < 16)
      return <text fg={11}>Resize to 52x16 or press Esc</text>;

    const shown = visible();
    index = Math.min(index, Math.max(0, shown.length-1));
    const selected = shown[index];
    const count = tasks.filter(task => task.done).length;
    const toggle = () => { if (selected) selected.done = !selected.done; };
    const remove = async () => {
      if (selected && await confirm(ui, 'Delete the selected task?', {title:'Checklist'}))
        tasks.splice(tasks.indexOf(selected),1);
    };

    return <box center kind="double" w={Math.min(76,cols)} h={Math.min(22,rows)}
                title="CHECKLIST   /   TAF 0.2" fg={14} titleStyle={{fg:11}}>
      <column padding={1} fg={7}>
        <row h={1}>
          <tabs id="filter" accessibleLabel="Filter tasks" items={tabs} selected={filter} focusStyle={active}
                onChange={({value}) => { filter = value; index = 0; }} />
          <text grow={1} align="end" fg={11}>{count} / {tasks.length} complete</text>
        </row>
        <progress value={tasks.length ? count/tasks.length : 0} fg={6} />
        <row grow={1} gap={1}>
          <box grow={1} kind="single" title="Tasks" fg={8}>
            {shown.length
              ? <list id="tasks" accessibleLabel="Task list" items={shown.map(t => (t.done ? '[x] ' : '[ ] ') + t.title)}
                      selected={index} fg={15} focusStyle={active}
                      onChange={({value}) => { index = value; }} onActivate={toggle} />
              : <text align="center" fg={7}>No tasks here</text>}
          </box>
          <box w={15} kind="single" title="Actions" fg={8}>
            <menu id="actions" accessibleLabel="Task actions" fg={14} focusStyle={active} items={[
              {label:'Toggle', disabled:!selected, action:toggle},
              {label:'Delete', disabled:!selected, action:remove},
              {label:'New task', action:() => focus('draft')},
            ]} />
          </box>
        </row>
        <row h={1} gap={1}>
          <input id="draft" placeholder="Type a new task" maxLength={80} value={draft}
                 fg={15} grow={1} onChange={({value}) => { draft = value; }} onActivate={add} />
          <button id="add" disabled={!draft.trim()} fg={11} onActivate={add}>Add</button>
        </row>
        <checkbox id="first" checked={first}
                  onChange={({value}) => { first = value; }}>Add to top</checkbox>
        <status align="center" bg={1} fg={15}>Tab focus   Arrows move   Enter run   Esc quit</status>
      </column>
    </box>;
  }, {
    pointer:true, initialFocus:'tasks',
    onKey({key}, {exit}) {
      if (key.name === 'escape') exit(tasks);
    },
  });
}
