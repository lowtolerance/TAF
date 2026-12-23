import { runView, themes } from '@lowtolerance/taf'

// The view only needs values and callbacks. The app owns the session state.
export function Counter({value, onIncrement, onQuit}) {
  return (
    <column gap={1}>
      <text align="center">Count  {value}</text>
      <button onActivate={onIncrement}>Increment</button>
      <button onActivate={onQuit}>Quit</button>
    </column>
  )
}

export default function app(ui) {
  let count = 0
  return runView(ui, ({cols, rows, exit}) =>
    <box center title="Hello TAF" w={Math.min(cols, 34)} padding={rows >= 9 ? 1 : 0}>
      <Counter value={count} onIncrement={() => { count++ }} onQuit={() => exit(count)} />
    </box>, {pointer:true, theme:themes.ocean})
}
