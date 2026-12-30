export default function GainMeter() {
  let gain = 65, muted = false;
  return <layer title="Gain meter">
    <text y={1} fg={11}>AUDIO  /  INPUT GAIN</text>
    <text y={3} fg={15}>{muted ? "MUTED" : "LIVE"}</text>
    <meter x={4} y={5} w={32} max={100} value={muted ? 0 : gain} fg={10} />
    <text x={4} y={6} w={8} align="start">0</text>
    <text x={12} y={6} w={16} fg={15}>{`${gain}%`}</text>
    <text x={28} y={6} w={8} align="end">100</text>
    <button id="gain" y={9}
      onLeft={() => gain = gain >= 5 ? gain - 5 : 0}
      onRight={() => gain = gain <= 95 ? gain + 5 : 100}
      onActivate={() => muted = !muted}>
      {muted ? "Restore sound" : "Mute input"}
    </button>
    <text y={12} fg={11}>Left / Right adjust   Enter toggles</text>
  </layer>;
}
