export default function Tempo() {
  const [bpm, setBpm] = useState(0);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState(0);
  return <layer title="Tempo sync">
    <text y={1} fg={14}>TEMPO SYNC</text>
    <text y={3}>{`Tempo   ${bpm} BPM`}</text>
    <text y={5}>{pending ? "Requesting..." : failed ? "Unavailable" : "Ready"}</text>
    <text y={6}>{`Error code   ${status}`}</text>
    <button y={8} id="sync" onActivate={async () => {
      setPending(true);
      await fetchInt("/tempo")
        .then(value => { setBpm(value); setFailed(false); setStatus(0); })
        .catch(code => { setFailed(true); setStatus(code); });
      setPending(false);
    }}>Get tempo</button>
    <button y={10} id="local" onActivate={async () => {
      const preset = await Promise.resolve(120);
      setBpm(preset);
      setFailed(false);
      setStatus(0);
    }}>Use 120 BPM</button>
  </layer>;
}
