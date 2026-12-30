import { runView } from '@lowtolerance/taf';

/**
 * The caller can store different groups of settings in separate objects.
 * @param {{
 *   id: string, options: readonly {key: string, label: string}[],
 *   values: Record<string, boolean>, onChange(key: string, enabled: boolean): void
 * }} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function SwitchList({ id, options, values, onChange }) {
  return <column gap={1}>
    {options.map(({ key, label }) =>
      <row key={key} h={1} gap={1}>
        <checkbox grow={1} id={id + '-' + key} checked={!!values[key]}
          fg={15} focusStyle={{ fg: 0, bg: 6 }}
          onChange={({ value }) => onChange(key, value)}>{label}</checkbox>
        <text fg={values[key] ? 10 : 7}>{values[key] ? ' ON' : 'OFF'}</text>
      </row>)}
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  const options = [
    { key: 'mentions', label: 'Direct mentions' },
    { key: 'threads', label: 'Thread replies' },
    { key: 'digest', label: 'Weekly digest' },
  ];
  /** @type {Record<string, boolean>} */
  const values = { mentions: true, threads: false, digest: true };
  return runView(ui, () =>
    <box center w={38} h={13} title=" Notifications " fg={10}>
      <column gap={1} padding={1}>
        <text fg={11}>{Object.values(values).filter(Boolean).length} of {options.length} alerts enabled</text>
        <SwitchList id="alerts" options={options} values={values}
          onChange={(key, enabled) => { values[key] = enabled; }} />
        <status align="center" bg={1} fg={15}>Tab move   Space toggle   Esc exit</status>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) { if (key.name === 'escape') exit(); } });
}
