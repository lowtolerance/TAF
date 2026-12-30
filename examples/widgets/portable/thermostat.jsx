export default function Thermostat() {
  let room = 20;
  const [target, setTarget] = useState(22);
  const [eco, setEco] = useState(false);
  return <layer title="Thermostat">
    <text y={1} fg={11}>CLIMATE  /  LIVING ROOM</text>
    <text x={4} w={16} y={3}>Room</text>
    <text x={20} w={16} y={3}>Target</text>
    <text x={4} w={16} y={4} fg={15}>{`${room} C`}</text>
    <text x={20} w={16} y={4} fg={14}>{`${eco ? 18 : target} C`}</text>
    <text y={6} fg={10}>{(eco ? 18 : target) <= room ? "Heat idle" : "Heating"}</text>
    <button id="comfort" y={8} onActivate={() => setEco(!eco)}
      onLeft={() => setTarget(target > 16 ? target - 1 : 16)}
      onRight={() => setTarget(target < 28 ? target + 1 : 28)}>
      {`Comfort   ${target} C`}
    </button>
    <text y={10} fg={15}>{eco ? "Eco hold at 18 C" : "Comfort mode"}</text>
    <text y={13} fg={11}>Left / Right adjust   Enter for Eco</text>
  </layer>;
}
