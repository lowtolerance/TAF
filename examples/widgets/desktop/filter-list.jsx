import { runView } from '@lowtolerance/taf';

/**
 * Filtering resets the cursor. Selection returns an original item, even after a search.
 * @param {{
 *   id: string, label: string, items: readonly string[], query: string, selected: number,
 *   onFilter(query: string): void, onSelect(index: number): void, onPick(item: string): void
 * }} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function FilterList({ id, label, items, query, selected, onFilter, onSelect, onPick }) {
  const matches = items.filter(item => item.toLowerCase().includes(query.trim().toLowerCase()));
  const index = Math.max(0, Math.min(selected, matches.length - 1));
  return <column gap={1} grow={1}>
    <row h={1} gap={1}>
      <text fg={11}>Find</text>
      <input id={id + '-query'} accessibleLabel={'Find ' + label} grow={1} value={query}
        placeholder="Type to filter" focusStyle={{ fg: 0, bg: 6 }}
        onChange={({ value }) => onFilter(value)}
        onActivate={() => matches.length ? onPick(matches[index]) : undefined} />
      <text fg={14}>{matches.length}/{items.length}</text>
    </row>
    {matches.length
      ? <list id={id} accessibleLabel={label} items={matches} selected={index} grow={1}
          fg={15} focusStyle={{ fg: 0, bg: 6 }} selectedStyle={{ fg: 11 }}
          onChange={({ value }) => onSelect(value)}
          onActivate={({ value }) => onPick(matches[value])} />
      : <text fg={14}>No matches. Try fewer letters.</text>}
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const items = ['Bay FM', 'East Channel', 'Harbor Radio', 'North FM', 'Sandbar', 'West FM'];
  let query = '', selected = 0, station = 'Bay FM';
  return runView(ui, () =>
    <box center w={38} h={14} title=" Station finder " fg={11}>
      <column padding={1} gap={1}>
        <FilterList id="radio" label="Stations" items={items} query={query} selected={selected}
          onFilter={text => { query = text; selected = 0; }}
          onSelect={i => { selected = i; }} onPick={name => { station = name; }} />
        <status bg={1} fg={15}>Tuned to {station}</status>
        <text fg={7}>Tab list   Enter tune   Esc exit</text>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
