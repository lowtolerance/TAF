export default function ConfirmReset() {
  let count = 12, armed = false;
  return <layer title="Confirm reset">
    <text y={1} fg={11}>COUNTER  /  SESSION</text>
    <text y={3} fg={15}>{`Laps recorded    ${count}`}</text>
    <text y={5} fg={14}>{armed ? "Clear all laps?" : "Session open"}</text>
    <button id="reset" y={7} onActivate={() => {
      count = armed ? 0 : count;
      armed = !armed;
    }}>{armed ? "Confirm reset" : "Reset counter"}</button>
    <button id="keep" y={9} onActivate={() => {
      count = armed ? count : count + 1;
      armed = false;
    }}>{armed ? "Cancel" : "Add a lap"}</button>
    <text y={12} fg={11}>{armed ? "Down to cancel   Enter confirms" : "Up / Down move   Enter selects"}</text>
  </layer>;
}
