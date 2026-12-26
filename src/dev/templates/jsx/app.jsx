import { Panel, runView, themes, useState } from '@lowtolerance/taf'
import { Counter } from './Counter.js'

export { Counter }

/** @param {{exit(value: number):void}} props */
function CounterApp({exit}) {
  const [count, setCount] = useState(0)
  return <Counter value={count} onIncrement={() => setCount(n => n + 1)} onQuit={() => exit(count)} />
}

/**
 * @param {import('@lowtolerance/taf').ViewHost} ui
 * @returns {Promise<number>}
 */
export default function app(ui) {
  return runView(ui, ({cols, rows, exit}) =>
    <Panel center title="Hello TAF" w={Math.min(cols, 34)} padding={rows >= 9 ? 1 : 0}>
      <CounterApp exit={exit} />
    </Panel>, {pointer:true, theme:themes.ocean, previewState:{id:'counter', version:1},
      debugValues:{CounterApp:{state:[0]},Counter:{props:['value']}}})
}
