import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  captureApp, recordApp, replayApp, assertAccessible, assertCaptureBudget, assertCleanCapture,
  assertSnapshot, snapshotCapture
} from '@lowtolerance/taf/testing'
import app from '../dist/app.js'

for (const profile of ['ansi', 'web']) {
  test(profile + ' keeps the cue and focus across a resize', async () => {
    const steps = [{key:'enter'}, {resize:[20,8]}]
    const {capture:active, trace} = await recordApp(app, {profile,steps,reducedMotion:true,inspect:true})
    assertAccessible(active, {focus:'Next cue', actions:['Next cue','Quit'], motion:'reduced'})
    assertCleanCapture(active)
    const again = await replayApp(app, JSON.parse(JSON.stringify(trace)))
    assertCleanCapture(again)
    assertCaptureBudget([active,again], {overflows:0, blockedWrites:0, flushes:8})
    assert.match(active.text, /2 \/ 4  Verse/)
    const end = await captureApp(app, {profile,steps:[...steps, {key:'tab'}, {key:'enter'}]})
    assert.equal(end.result, 1)
  })
}

test('clicking Next cue matches Enter', async () => {
  const {frame} = await captureApp(app)
  const i = frame.ch.join('').indexOf('Next cue')
  assert.ok(i >= 0)
  const click = [i % frame.cols, Math.floor(i / frame.cols)]
  const [key, mouse, touch] = await Promise.all([{key:'enter'}, {click}, {tap:click}].map(step =>
    captureApp(app, {steps:[step]})))
  assert.match(key.text, /2 \/ 4  Verse/)
  for (const report of [mouse, touch]) assertSnapshot(snapshotCapture(key), snapshotCapture(report))
})
