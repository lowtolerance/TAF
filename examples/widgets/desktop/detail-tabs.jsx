import { runView } from '@lowtolerance/taf';

/**
 * Each page supplies a tab label and arbitrary JSX content.
 * @param {{
 *   id: string, label: string, selected: number, onSelect(index: number): void,
 *   pages: readonly {label: string, content: import('@lowtolerance/taf').Tree}[]
 * }} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function DetailTabs({ id, label, pages, selected, onSelect }) {
  if (!pages.length) return <text>No pages</text>;
  const index = Math.max(0, Math.min(selected, pages.length - 1));
  return <column gap={1} grow={1}>
    <tabs id={id} accessibleLabel={label} items={pages.map(page => page.label)}
      selected={index} fg={7} focusStyle={{ fg: 0, bg: 3 }} selectedStyle={{ fg: 11 }}
      onChange={({ value }) => onSelect(value)} />
    {pages[index].content}
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const pages = [
    { label: 'Gate', content: <column gap={1}>
      <text fg={11}>PIER  04</text><text>Board at the east ramp.</text>
      <text fg={10}>Accessible entrance open</text>
    </column> },
    { label: 'Route', content: <column gap={1}>
      <text fg={11}>HARBOR LOOP</text><text>Old Town  /  Pier 4  /  Dunes</text>
      <text fg={14}>Crossing time   18 minutes</text>
    </column> },
    { label: 'Fares', content: <column gap={1}>
      <text fg={11}>DAY PASSES</text><text>Adult     $8</text><text>Child     $4</text>
    </column> },
  ];
  let selected = 0;
  return runView(ui, () =>
    <box center w={38} h={13} title=" Ferry guide " fg={11}>
      <column padding={1} fg={15}>
        <DetailTabs id="ferry" label="Ferry details" pages={pages} selected={selected}
          onSelect={i => { selected = i; }} />
        <status bg={1} align="center">Left / Right change tab   Esc exit</status>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
