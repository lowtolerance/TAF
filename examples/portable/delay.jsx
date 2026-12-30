export default function DelayTime() {
  const [bpm,setBpm] = useState(decimal(120));
  const [note,setNote] = useState("quarter");
  const [ratio,setRatio] = useState(1.0);
  return <layer title="Delay calculator">
    <text y={1} fg={14}>DELAY TIME</text>
    <text y={3}>{(note.trim().toUpperCase() + " NOTE").slice(0, 24)}</text>
    <text y={5}>{`${(6000.0 * ratio / bpm * 10).toFixed(2)} ms`}</text>
    <button id="tempo" y={8} onActivate={()=>setBpm(120)}
      onLeft={()=>setBpm(bpm > 30 ? bpm - 0.5 : bpm)}
      onRight={()=>setBpm(bpm < 300 ? bpm + 0.5 : bpm)}>
      {`Tempo  ${bpm.toFixed(1)} BPM`}
    </button>
    <button id="note" y={10} onActivate={()=>{
      setNote(note === "quarter" ? "dotted eighth" : "quarter");
      setRatio(note.startsWith("dotted") ? 0.75 : 1.0);
    }}>Switch subdivision</button>
  </layer>;
}
