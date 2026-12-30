import { runView } from '@lowtolerance/taf';

/**
 * Mount the safe action first and keep focus there when opening the prompt.
 * @param {{
 *   id: string, question: string, accept: string,
 *   onAccept(): void, onCancel(): void
 * }} props
 * @returns {import('@lowtolerance/taf').ViewNode}
 */
export function ConfirmRow({ id, question, accept, onAccept, onCancel }) {
  return <column gap={1}>
    <text fg={15}>{question}</text>
    <row h={1} gap={2}>
      <button id={id + '-cancel'} fg={7} focusStyle={{ fg: 0, bg: 6 }}
        onActivate={onCancel}>Cancel</button>
      <button id={id + '-accept'} fg={14} focusStyle={{ fg: 15, bg: 4 }}
        onActivate={onAccept}>{accept}</button>
    </row>
  </column>;
}

/** @param {import('@lowtolerance/taf').ViewHost} ui */
export default function demo(ui) {
  let asking = true, saved = false;
  return runView(ui, () =>
    <box center w={38} h={12} fg={13} title=" Save preset ">
      <column padding={1} gap={1}>
        <status fg={15} bg={5}> Studio A      /      Slot 02 </status>
        {asking
          ? <ConfirmRow id="preset" question="Replace the current preset?" accept="Replace"
              onCancel={() => { asking = false; }}
              onAccept={() => { saved = true; asking = false; }} />
          : <column gap={1}>
              <text fg={10}>{saved ? 'Preset saved.' : 'Kept the old preset.'}</text>
              <button id="again" onActivate={() => { saved = false; asking = true; }}>Try again</button>
            </column>}
        <text fg={7}>{asking ? 'Tab move   Enter pick   Esc cancel' : 'Enter retry   Esc exit'}</text>
      </column>
    </box>,
    { pointer: true, onKey({ key }, { exit }) {
      if (key.name === 'escape') { if (asking) asking = false; else exit(); }
    } });
}
