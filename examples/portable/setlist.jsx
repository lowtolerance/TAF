export default function Setlist() {
  const [song, setSong] = useState(1);
  const [pending, setPending] = useState(false);
  const [count, setCount] = useState(0);
  const queue = useList([3, 7], 5);
  useEffect(() => setCount(queue.length), [queue.length]);
  return <layer title="Set list">
    <text fg={14}>{`SET LIST   ${count} / 5`}</text>
    <layer y={2} h={5}>
      {queue.map((item, index) => <text>{`${index + 1}. Song ${item}`}</text>)}
    </layer>
    <button y={8} id="add" onLeft={() => setSong(song - 1)}
        onRight={() => setSong(song + 1)} onActivate={() => queue.push(song)}>
      {`Add song ${song}`}
    </button>
    <button y={9} id="next" onActivate={async () => {
      setPending(true);
      await delay(1000);
      queue.shift();
      setPending(false);
    }}>{pending ? "Counting in..." : "Play next in 1 second"}</button>
    <button y={10} id="undo" onActivate={() => queue.pop()}>Remove last</button>
    <button y={11} id="reset" onActivate={() => queue.clear()}>Clear</button>
  </layer>;
}
