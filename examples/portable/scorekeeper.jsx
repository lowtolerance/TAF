export default function Scorekeeper() {
  let home = 0, away = 0;
  return (
    <layer title="Scorekeeper">
      <text y={1} fg={14}>SCOREKEEPER</text>
      <layer y={3}>
        <text x={2} w={16} fg={11}>{`Home  ${home}`}</text>
        <text x={22} w={16} fg={13}>{`Away  ${away}`}</text>
      </layer>
      <text y={5} fg={10}>{home === away ? "Tie" : home > away ? "Home leads" : "Away leads"}</text>
      <button id="home" y={7} onActivate={() => home = home + 1}
        onLeft={() => home = home - 1} onRight={() => home = home + 1}>Home</button>
      <button id="away" y={8} onActivate={() => away = away + 1}
        onLeft={() => away = away - 1} onRight={() => away = away + 1}>Away</button>
      <button id="reset" y={10} onActivate={() => { home = 0; away = 0; }}>New game</button>
      <text y={13} fg={11}>Left -1    Right / Select +1</text>
    </layer>
  );
}
