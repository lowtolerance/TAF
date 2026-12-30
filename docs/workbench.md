# Workbench

Start a stopwatch, move its row, then remove another stopwatch while it runs. The [Workbench sample](../examples/workbench/app.jsx) shows how TAF keeps each component's state, focus and cleanup tied to the right task.

## Try it

Run `npm run workbench` in the checkout for a keyboard session. For a terminal that supports SGR mouse reports, run `npm run workbench -- --mouse sgr`. The compiled app is also in the Workbench tab of `npm run dev`.

For the source and component tree together, run `npm run workbench:web`. Open the printed local URL and find **JSX inspector** beside or below the preview. The inspector shows the mounted components, the hooks each one uses and the current focus position. A save restarts the preview and clears these in-memory timers.

1. Press **Enter** to start Design. Leave the keyboard alone for a few seconds. Its time updates while Build stays at zero.
2. Press **R** to reverse the order. The running timer moves with Design. Press **Enter** again to pause it. Focus followed the same button.
3. Press **A** to add Review. Find the third `Timer` in the inspector. Use **Tab** to reach its Start button and press **Enter**, or click Start in the Review row.
4. Press **A** again. Review leaves the tree and its interval stops. Adding it back gives you a fresh timer. The other two keep their readings.

Tab and Shift+Tab move between buttons. Left and Right move within the current row. Enter and Space activate the focused button. Reset stops that task and clears its time. Escape exits.

Try resizing from 80 × 25 to 40 × 14. The narrow layout uses the button labels to convey state. A smaller terminal shows a resize prompt. Running timers continue until paused, reset, removed or the session ends.

## Read the code

`Workbench` uses a reducer for the ordered task names. `TimerList` supplies layout and receives rows through `children`. Adding a task requires no edits to the layout or the timing code.

```jsx
<TimerList compact={compact}>
  {tasks.map(name => <Timer key={name} name={name} compact={compact} />)}
</TimerList>
```

The names in this example are unique and fixed. For editable names, use stable task IDs as keys. The key identifies a component among siblings. Widget IDs such as `Design-run` identify focus targets. The Design button requests initial focus with `autoFocus`, and each `FocusScope` handles horizontal navigation within one row.

Each `Timer` calls `useStopwatch()` during render. The custom hook combines local running and elapsed state, a reference to the start time, and an effect. The effect subscribes only while running and returns a function that clears its interval. Elapsed time comes from a monotonic clock so delayed callbacks still report the correct reading. A state update wakes the existing view loop without requesting another key.

`Clock.Provider` shares a clock with the timers through `useContext`. The [reference tests](../test/reference/workbench.test.js) inject a controllable clock to check delayed updates, pause and resume, keyed reordering, interval disposal and CP437 output. Run `node --test test/reference/workbench.test.js` after rebuilding edits with `npm run build:jsx`.

## Check caller isolation

Run `node scripts/check-workbench.mjs` from the checkout. This short simulation opens 100 CP437 byte sessions and 100 cell sessions. Each receives a distinct time reading, reverses the task order and resizes. Half exit normally and half disconnect with a running timer. The check asserts independent readings, focus retention, zero input overflows and release of intervals, pending reads and transport listeners. It uses in-memory transports and simulated clocks.
