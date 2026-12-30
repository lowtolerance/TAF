export default function TicketQueue() {
  const tickets = useList([17, 18], 4);
  let last = 18;
  return <layer title="Ticket queue">
    <text y={1} fg={11}>SERVICE  /  WAITING ROOM</text>
    <text y={3} fg={14}>{`${tickets.length} of 4 seats filled`}</text>
    <layer y={4} h={4}>
      {tickets.map((ticket, index) =>
        <text fg={15}>{`${index + 1}.   Ticket #${ticket}`}</text>)}
    </layer>
    <button id="issue" y={9} onActivate={() => {
      last = tickets.length === 4 ? last : last === 9999 ? 1 : last + 1;
      tickets.push(last);
    }}>{tickets.length === 4 ? "Queue full" : "Issue ticket"}</button>
    <button id="serve" y={10} onActivate={() => tickets.shift()}>
      {tickets.length === 0 ? "No one waiting" : "Serve first ticket"}
    </button>
    <text y={13} fg={11}>Up / Down move   Enter selects</text>
  </layer>;
}
