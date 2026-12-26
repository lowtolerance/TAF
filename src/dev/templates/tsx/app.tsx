import { Button, Stack, Panel, Progress, Text, runView, themes, useState } from '@lowtolerance/taf'
import type { ViewHost } from '@lowtolerance/taf'
import { cues } from './cues.js'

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

export default function app(ui: ViewHost) {
  return runView<number>(ui, ({cols, rows, exit}) =>
    <Panel center title="Set List" w={Math.min(cols, 40)} padding={rows >= 14 ? 1 : 0}>
      <SetList exit={exit} roomy={rows >= 14 && cols >= 38} />
    </Panel>, {pointer:true, theme:themes.ocean, previewState:{id:'set-list', version:1},
      debugValues:{SetList:{props:['roomy'],state:[0]}}})
}
