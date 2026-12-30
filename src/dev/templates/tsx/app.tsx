import { Button, Stack, Panel, Progress, Text, runView, createProgressiveTheme, themes, useState } from '@lowtolerance/taf'
import type { ViewHost, PresentationCapabilities } from '@lowtolerance/taf'
import { cues } from './cues.js'
import { hex } from '@lowtolerance/taf/term/screen'

const theme = createProgressiveTheme({
  ansi16: {...themes.ocean, focus:{fg:0, bg:6}},
  indexed256: {title:{fg:87}, focus:{bg:80}},
  truecolor: {title:{fg:hex('#72f6ff')}, focus:{bg:hex('#45cfca')}}
})

function SetList({exit, roomy}: {exit: (index: number) => void, roomy: boolean}) {
  const [index, setIndex] = useState(0)
  return (
    <Stack gap={roomy ? 1 : 0}>
      <Text align="center">{index + 1} / {cues.length}  {cues[index]}</Text>
      <Progress value={(index + 1) / cues.length} accessibleLabel="Set progress" />
      {roomy && <Text align="center">Enter advances. Tab moves focus.</Text>}
      <Button id="next" autoFocus onActivate={() => setIndex(i => (i + 1) % cues.length)}>Next cue</Button>
      <Button id="quit" onActivate={() => exit(index)}>Quit</Button>
    </Stack>
  )
}

export default function app(ui: ViewHost & {capabilities: PresentationCapabilities}) {
  return runView<number>(ui, ({cols, rows, exit}) =>
    <Panel center title="Set List" w={Math.min(cols, 40)} padding={rows >= 14 ? 1 : 0}>
      <SetList exit={exit} roomy={rows >= 14 && cols >= 38} />
    </Panel>, {pointer:true, theme:theme(ui.capabilities), previewState:{id:'set-list', version:1},
      debugValues:{SetList:{props:['roomy'],state:[0]}}})
}
