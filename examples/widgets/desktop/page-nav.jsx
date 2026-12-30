import { runView } from '@lowtolerance/taf';

/**
 * Use zero-based pages in code and one-based page numbers on screen.
 * @param {{id: string, page: number, count: number, onPage(page: number): void}} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function PageNav({ id, page, count, onPage }) {
  if (count < 1) return <text>No pages</text>;
  const index = Math.max(0, Math.min(page, count - 1));
  /** @param {import('@lowtolerance/taf').KeyEvent} event */
  function move(event) {
    if (!['left', 'right'].includes(event.key.name)) return;
    event.preventDefault();
    const next = index + (event.key.name === 'left' ? -1 : 1);
    if (next >= 0 && next < count) return onPage(next);
  }
  return <row h={1} onKey={move}>
    <button id={id + '-prev'} disabled={!index} focusStyle={{ fg: 0, bg: 6 }}
      onActivate={() => onPage(index - 1)}>Prev</button>
    <text align="center" fg={14} grow={1}>{index + 1} / {count}</text>
    <button id={id + '-next'} disabled={index === count - 1} focusStyle={{ fg: 0, bg: 6 }}
      onActivate={() => onPage(index + 1)}>Next</button>
  </row>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const days = [
    ['Friday', '19:00   Opening set', '20:30   Piano trio'],
    ['Saturday', '16:00   Jam session', '21:00   Brass band'],
    ['Sunday', '13:00   Songwriters', '17:30   Closing set'],
  ];
  let page = 0;
  return runView(ui, () =>
    <box center w={38} h={13} title=" Festival program " fg={14}>
      <column gap={1} padding={1} fg={15}>
        <status bg={1}> {days[page][0]}</status>
        <text h={2}>{days[page].slice(1).join('\n')}</text>
        <PageNav id="days" page={page} count={days.length} onPage={i => { page = i; }} />
        <text fg={7}>Left / Right page   Esc exit</text>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
