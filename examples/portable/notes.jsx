export default function Notes() {
  const [note,setNote] = useState("Café del Mar — clean intro, soft attack. Add the dotted eighth delay for verse 2. 東京 🎸");
  return <layer title="Set notes">
    <text y={1} fg={14}>Répétition · 120 BPM</text>
    <text y={3} h={4} align="start">{note}</text>
    <text y={8}>{`Length  ${note.length}`}</text>
    <button id="upper" y={10} onActivate={()=>setNote(note.toUpperCase())}>Uppercase</button>
    <button id="edit" y={11} onActivate={()=>setNote(note + " Écho")}>Append Écho</button>
  </layer>;
}
