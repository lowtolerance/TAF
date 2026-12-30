export default function ModeSelector() {
  let choice = 0, active = 0;
  return <layer title="Mode selector">
    <text y={1} fg={11}>LIGHTS  /  SCENE</text>
    <text x={2} w={12} y={4} fg={15}>{choice === 0 ? "[ Read ]" : "Read"}</text>
    <text x={14} w={12} y={4} fg={15}>{choice === 1 ? "[ Movie ]" : "Movie"}</text>
    <text x={26} w={12} y={4} fg={15}>{choice === 2 ? "[ Night ]" : "Night"}</text>
    <text y={6} fg={14}>{choice === 0 ? "Warm white" : choice === 1 ? "Low amber" : "Soft blue"}</text>
    <button id="scene" y={8}
      onLeft={() => choice = choice === 0 ? 2 : choice - 1}
      onRight={() => choice = choice === 2 ? 0 : choice + 1}
      onActivate={() => active = choice}>
      {choice === active ? "Scene active" : "Apply scene"}
    </button>
    <text y={10} fg={10}>{active === 0 ? "Using Read" : active === 1 ? "Using Movie" : "Using Night"}</text>
    <text y={13} fg={11}>Left / Right browse   Enter applies</text>
  </layer>;
}
