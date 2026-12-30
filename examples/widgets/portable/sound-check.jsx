export default function SoundCheck() {
  let input = true, monitors = false, recorder = false;
  return <layer title="Session checklist">
    <text y={1} fg={11}>STUDIO  /  SOUND CHECK</text>
    <meter x={5} y={3} w={30} fg={10} max={3} value={input + monitors + recorder} />
    <text y={4} fg={15}>{`${input + monitors + recorder} of 3 complete`}</text>
    <button y={6} id="input" onActivate={() => input = !input}>
      {input ? "Done  /  Input level" : "Open  /  Input level"}
    </button>
    <button y={7} id="monitors" onActivate={() => monitors = !monitors}>
      {monitors ? "Done  /  Monitor mix" : "Open  /  Monitor mix"}
    </button>
    <button y={8} id="recorder" onActivate={() => recorder = !recorder}>
      {recorder ? "Done  /  Record take" : "Open  /  Record take"}
    </button>
    <text y={10} fg={14}>{input && monitors && recorder ? "Session ready" : "Setup in progress"}</text>
    <text y={13} fg={11}>Up / Down move   Enter checks a task</text>
  </layer>;
}
