// Shared desktop and embedded application. Slots identify the native DSP channels.
export default (
  <Pedalboard>
    <Heading title="TAF   /   PEDALBOARD" compact="PEDALBOARD" paused="PEDALBOARD PAUSED" color={224} />
    <Status simulated="SIMULATED CONTROLS" a2="A2   /   48 kHz STEREO" bypass="TRUE BYPASS   /   LEFT"
            stereo="I2S   /   48 kHz STEREO" dry="DRY BYPASS" />
    <Pedal slot="boost" label="Boost" row={4} level={2} enabled={false} />
    <Pedal slot="echo" label="Echo" row={6} level={4} enabled={true} />
    <Pedal slot="reverb" label="Reverb" row={8} level={3} enabled={true} />
    <Readout row={11} color={11} paused="Select to resume" />
    <Help row={13} color={79} text="Up/Down move  L/R level  Enter toggle"
          compact="Up/Down  OK toggle" paused="Back again resets all pedals" />
    <Controls up="previous" down="next" left="decrease" right="increase"
              enter="toggle" escape="pause" bypass="bypass" />
    <Paused enter="resume" escape="reset" bypass="bypass" />
  </Pedalboard>
);
