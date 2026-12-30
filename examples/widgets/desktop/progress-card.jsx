import { runView } from '@lowtolerance/taf';

/**
 * Show a count as well as a bar, including when the total is unknown.
 * @param {{label: string, done: number, total: number}} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function ProgressCard({ label, done, total }) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  return <column gap={1}>
    <row h={1}>
      <text grow={1} fg={15}>{label}</text>
      <text fg={14}>{total > 0 ? Math.round(ratio * 100) + '%' : 'Pending'}</text>
    </row>
    <progress accessibleLabel={label} fg={ratio === 1 ? 10 : 11} value={ratio} />
    <status fg={ratio === 1 ? 10 : 7}>{done} complete{total > 0 ? ' of ' + total : ''}</status>
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const total = 8;
  let done = 3;
  return runView(ui, () =>
    <box center w={38} h={13} title=" Field notes " fg={11}>
      <column gap={1} padding={1}>
        <ProgressCard label="Photos reviewed" done={done} total={total} />
        <button id="review" fg={15} focusStyle={{ fg: 0, bg: 6 }}
          onActivate={() => { done = done === total ? 0 : done + 1; }}>
          {done === total ? 'Start over' : 'Review next'}
        </button>
        <text fg={7}>Enter advance   Esc exit</text>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
