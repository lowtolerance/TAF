import { Panel, runView, createProgressiveTheme, themes, useState } from '@lowtolerance/taf'
import { Counter } from './Counter.js'
import { hex } from '@lowtolerance/taf/term/screen'

const theme = createProgressiveTheme({
  ansi16: {...themes.ocean, focus:{fg:0, bg:6}},
  indexed256: {title:{fg:87}, focus:{bg:80}},
  truecolor: {title:{fg:hex('#72f6ff')}, focus:{bg:hex('#45cfca')}}
})

export { Counter }

/** @param {{exit(value: number):void}} props */
function CounterApp({exit}) {
  const [count, setCount] = useState(0)
  return <Counter value={count} onIncrement={() => setCount(n => n + 1)} onQuit={() => exit(count)} />
}

/**
 * @param {import('@lowtolerance/taf').ViewHost & {capabilities: import('@lowtolerance/taf').PresentationCapabilities}} ui
 * @returns {Promise<number>}
 */
export default function app(ui) {
  return runView(ui, ({cols, rows, exit}) =>
    <Panel center title="Hello TAF" w={Math.min(cols, 34)} padding={rows >= 9 ? 1 : 0}>
      <CounterApp exit={exit} />
    </Panel>, {pointer:true, theme:theme(ui.capabilities), previewState:{id:'counter', version:1},
      debugValues:{CounterApp:{state:[0]},Counter:{props:['value']}}})
}
