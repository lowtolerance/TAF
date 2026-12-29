// Small-screen adaptation of the TAF checklist.
export default function Checklist() {
  let tuned = false, level = false, pedals = false, record = false;
  return (
    <layer title="Sound check">
      <text y={1} fg={14}>SOUND CHECK</text>
      <layer x={4} y={3} w={32}>
        <meter value={tuned + level + pedals + record} max={4} fg={11} />
      </layer>
      <button id="tune" y={5} onActivate={() => tuned = !tuned}>
        {tuned ? "Done   Tune guitar" : "Open   Tune guitar"}
      </button>
      <button id="level" y={6} onActivate={() => level = !level}>
        {level ? "Done   Set input gain" : "Open   Set input gain"}
      </button>
      <button id="pedals" y={7} onActivate={() => pedals = !pedals}>
        {pedals ? "Done   Check effects" : "Open   Check effects"}
      </button>
      <button id="record" y={8} onActivate={() => record = !record}>
        {record ? "Done   Arm recorder" : "Open   Arm recorder"}
      </button>
      <text y={10} fg={10}>{tuned && level && pedals && record ? "Ready to play" : "Select toggles a task"}</text>
      <button id="clear" y={12} fg={14} onActivate={() => {
        tuned = false; level = false; pedals = false; record = false;
      }}>Start over</button>
    </layer>
  );
}
