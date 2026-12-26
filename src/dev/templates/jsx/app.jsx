import { Panel, runView, themes } from '@lowtolerance/taf'
import { Counter } from './Counter.js'

export { Counter }

/**
 * @param {import('@lowtolerance/taf').ViewHost} ui
 * @returns {Promise<number>}
 */
export default function app(ui) {
  let count = 0
  return runView(ui, ({cols, rows, exit}) =>
    <Panel center title="Hello TAF" w={Math.min(cols, 34)} padding={rows >= 9 ? 1 : 0}>
      <Counter value={count} onIncrement={() => { count++ }} onQuit={() => exit(count)} />
    </Panel>, {pointer:true, theme:themes.ocean})
}
