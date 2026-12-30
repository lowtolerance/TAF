export default function Forecast() {
  const report = useJSON();
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  return <layer title="Weather">
    <text y={1} fg={14}>VIRGINIA BEACH</text>
    <text y={3}>{jsonText(report.timezone, 32).replace("_", " ").toUpperCase()}</text>
    <text y={4}>{`Now  ${jsonDecimal(report.current.temperature_2m, 1)} F`}</text>
    <text y={6}>Daily highs</text>
    <layer y={7} h={4}>
      {report.daily.temperature_2m_max.slice(0,4).map((high,i) =>
        <text>{`Day ${i+1}   ${jsonDecimal(high,1)} F`}</text>)}
    </layer>
    <text y={5}>{busy || jsonCount(report.daily.temperature_2m_max) === 0 ? "" :
      ((jsonNumber(report.current.temperature_2m) - 32) * 5 / 9).toFixed(1) + " C"}</text>
    <button id="refresh" y={12} onActivate={()=>{
      setBusy(true);
      fetchJSON("https://api.open-meteo.com/v1/forecast?latitude=36.85&longitude=-75.98&current=temperature_2m&daily=temperature_2m_max&temperature_unit=fahrenheit&timezone=America/New_York",report)
        .then(()=>setFailed(false)).catch(()=>setFailed(true)).finally(()=>setBusy(false));
    }}>{busy ? "Updating..." : failed ? "Unavailable - retry" : "Refresh"}</button>
    <text y={14}>Weather data by Open-Meteo</text>
  </layer>;
}
