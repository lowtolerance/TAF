import { runView } from '@lowtolerance/taf';

/**
 * Menu actions receive stable command names even when the rows move.
 * @param {{
 *   id: string, label: string, selected: number,
 *   entries: readonly {label: string, command: string, hint: string, disabled?: boolean}[],
 *   onSelect(index: number): void, onRun(command: string): void
 * }} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function ActionMenu({ id, label, entries, selected, onSelect, onRun }) {
  const entry = entries[selected];
  return <column grow={1} gap={1}>
    <menu id={id} accessibleLabel={label} items={entries} selected={selected} grow={1}
      fg={15} focusStyle={{ fg: 0, bg: 3 }}
      onChange={({ value }) => onSelect(value)}
      onActivate={({ value }) => onRun(entries[value].command)} />
    <text fg={11}>{entry?.hint ?? 'No actions available'}</text>
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const entries = [
    { label: 'New note', command: 'new', hint: 'Start a blank page' },
    { label: 'Publish', command: 'publish', hint: 'Post to the board', disabled: true },
    { label: 'Archive', command: 'archive', hint: 'Move this note out of the inbox' },
    { label: 'Pin note', command: 'pin', hint: 'Keep this note at the top' },
  ];
  let selected = 0, last = 'none';
  return runView(ui, () =>
    <box center w={38} h={14} title=" Note actions " fg={11}>
      <column padding={1} gap={1}>
        <ActionMenu id="note" label="Note actions" entries={entries} selected={selected}
          onSelect={i => { selected = i; }} onRun={command => { last = command; }} />
        <status bg={1} fg={15}>Last command   {last}</status>
        <text fg={7}>Up / Down   Enter run   Esc exit</text>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
