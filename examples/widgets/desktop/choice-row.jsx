import { runView } from '@lowtolerance/taf';

/**
 * Use stable values so changing a label or moving an option keeps the selection.
 * @template {string|number} T
 * @param {{
 *   id: string, label: string, options: readonly {label: string, value: T}[],
 *   value: T, onChange(value: T): void
 * }} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function ChoiceRow({ id, label, options, value, onChange }) {
  return <column gap={1}>
    <text fg={14}>{label}</text>
    <row gap={1} h={1}>
      {options.map(option =>
        <button key={option.value} id={id + '-' + option.value}
          accessibleLabel={option.label + (option.value === value ? ' selected' : '')}
          fg={option.value === value ? 10 : 7} focusStyle={{ fg: 0, bg: 6 }}
          onActivate={() => onChange(option.value)}>
          {option.value === value ? '* ' : '  '}{option.label}
        </button>)}
    </row>
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const options = [
    { value: 5, label: '5m' }, { value: 15, label: '15m' }, { value: 30, label: '30m' },
  ];
  let minutes = 5;
  return runView(ui, () =>
    <box center w={38} h={13} title=" Break timer " fg={14}>
      <column padding={1} gap={1}>
        <ChoiceRow id="break" label="Remind me in" options={options} value={minutes}
          onChange={n => { minutes = n; }} />
        <progress fg={10} value={minutes / 30} accessibleLabel="Fraction of half an hour" />
        <text fg={15}>Selected delay   {minutes} minutes</text>
        <status align="center" fg={7}>Tab move   Enter set   Esc exit</status>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
