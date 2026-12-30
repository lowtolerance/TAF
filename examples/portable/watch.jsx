export default function Watch() {
  const [stars,setStars] = useState(0);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState(false);
  const [code,setCode] = useState(0);
  return <layer title="Repository watch">
    <text y={1} fg={14}>lowtolerance / TAF</text>
    <text y={4}>{`GitHub stars   ${stars}`}</text>
    <text y={6}>{loading ? "Updating..." : error ? "Unavailable" : "Ready"}</text>
    <text y={7}>{`Error code   ${code}`}</text>
    <button id="refresh" y={10} onActivate={() => {
      setLoading(true);
      fetchJSON("https://api.github.com/repos/lowtolerance/TAF", "stargazers_count")
        .then(value => { setStars(value); setError(false); setCode(0); })
        .catch(status => { setError(true); setCode(status); })
        .finally(() => setLoading(false));
    }}>Refresh from GitHub</button>
  </layer>;
}
