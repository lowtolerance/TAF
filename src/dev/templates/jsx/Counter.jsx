import { Button, Column, Text } from '@lowtolerance/taf'

// The view only needs values and callbacks. CounterApp owns the count.
/** @param {{value: number, onIncrement(): void, onQuit(): void}} props */
export function Counter({value, onIncrement, onQuit}) {
  return (
    <Column gap={1}>
      <Text align="center">Count  {value}</Text>
      <Button id="increment" autoFocus onActivate={onIncrement}>Increment</Button>
      <Button id="quit" onActivate={onQuit}>Quit</Button>
    </Column>
  )
}
