# Stateful JSX components

Each interactive view owns its component instances. A button can keep its own count, two buttons can share a parent’s state, and two callers can open the same app independently. No separate renderer, input reader or runtime dependency is needed.

Try [Workbench](workbench.md) with `npm run workbench:web` in the checkout. Start Design, reverse the rows, and watch the running timer move with its task. Run `npm run workbench` for the compiled terminal version.

## A reusable counter

```jsx
import { Button, Column, Text, runView, useState } from '@lowtolerance/taf'

function Counter({name}) {
  const [count, setCount] = useState(0)
  return <Button id={name} onActivate={() => setCount(n => n + 1)}>
    {name} {count}
  </Button>
}

export default function app(ui) {
  return runView(ui, ({exit}) =>
    <Column>
      <Text>Enter adds one. Tab switches counters.</Text>
      {['Calls', 'Messages'].map(name => <Counter key={name} name={name} />)}
      <Button onActivate={() => exit()}>Quit</Button>
    </Column>,
    {pointer:true})
}
```

Call hooks at the top level of a synchronous function component. Render it as `<Counter />` or `createElement(Counter, props)`. The callback passed to `runView` builds the root tree. It can pass `exit`, `focus` or other host actions into a component. A direct call to a function shares the caller’s slots, which is useful for a custom hook such as [useStopwatch](../examples/workbench/app.jsx).

Keep the order and number of hooks stable. Place conditions inside an effect or conditionally render a child component. A changed hook sequence throws an error naming the component. Development JSX adds source locations. Stateless `draw` and `normalize` still resolve ordinary functions and reject hooks because they own no component lifetime.

## Identity and composition

- A component retains its slots when its function, parent and sibling position stay the same. Use a unique string or numeric `key` among siblings so state follows a moving row. Each nested array and fragment has its own sibling list. A changed key, changed type or removal discards that instance. Define component functions outside the render callback.
- Use a separate stable `id` on each focusable control. IDs are unique within the view. They preserve keyboard focus and uncontrolled widget state. For a full reset, change the relevant widget IDs as well as the component key. See [focus groups](focus.md).
- To share a value between siblings, move it to the closest common parent and pass values and actions down as props. Use `children` for reusable layouts. Use a context to supply a shared value deeper in a subtree.

```jsx
import { Column, Text, createContext, useContext } from '@lowtolerance/taf'

const Units = createContext('minutes')

function Report({units, children}) {
  return <Units.Provider value={units}><Column>{children}</Column></Units.Provider>
}

function Duration({value}) {
  const units = useContext(Units)
  return <Text>{value} {units}</Text>
}

export function Summary() {
  return <Report units="seconds"><Duration value={12} /></Report>
}
```

The closest matching provider supplies the value, including an explicit `undefined`. Without a provider the default is used. Keep defaults immutable. A provider passes a reference through the tree and never copies or persists its contents. Create mutable models inside the view or its host.

## Hooks

| Call | Result |
| --- | --- |
| `useState(initial)` | A value and stable setter. Pass an initializer function for expensive defaults. The setter accepts a value or an updater applied to the latest value. To store a function, wrap it in another function. |
| `useReducer(reduce, initial, init?)` | State and a stable dispatch function. Optional `init(initial)` runs once per mount. The latest committed reducer handles each action. |
| `useRef(initial)` | A stable object with a writable `current` field. Writing it does not schedule a redraw. |
| `useMemo(compute, deps)` | A cached calculation. Keep the calculation synchronous and free of side effects. |
| `useContext(Context)` | The closest provided value or the default. |
| `useEffect(setup, deps)` | Synchronous setup after a successful paint, optionally returning a synchronous cleanup function. |

A setter applies the update immediately. The current render still sees its previous snapshot. Repeated updates coalesce into a redraw and unchanged values compare equal with `Object.is`. Update from an event, effect or subscription. Updating during render is an error. Treat state as immutable and return a new value when it changes.

## Subscriptions and cleanup

```jsx
function useUnread(mailbox) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    setCount(mailbox.unread())
    const unsubscribe = mailbox.subscribe(setCount)
    return () => unsubscribe()
  }, [mailbox])
  return count
}
```

For effects and memoized calculations, omit dependencies to run on every draw. Use `[]` for one setup per mount. Otherwise each entry is compared with `Object.is`. A successful redraw retires replaced effects before setting up new ones. Removing a subtree cleans up children before parents, with hooks in reverse order. Retired setters ignore later deliveries. For asynchronous work, start it inside a synchronous setup and cancel it from cleanup. Handle errors in the async task.

A successful interactive draw counts even if the host combines several frames for transport. Layout and paint errors do not start draft effects. Clipping and temporarily entering a child app preserve the parent’s components. A subscription may continue updating the parent during a child visit. The parent repaints after getting input ownership back. Explicitly unsubscribe or pause work that should stop while hidden.

`runView` owns disposal on exit, error and disconnect. With `createView({onInvalidate})`, use the callback to schedule a later draw in your existing host loop. Finish the event before drawing. Call `view.dispose()` in a `finally` block to release effects, pointer capture and motion resources. Disposal is idempotent. For tests, inspect a committed frame with `view.inspect()` or opt into [the JSX inspector](development.md#inspect-jsx-components).
