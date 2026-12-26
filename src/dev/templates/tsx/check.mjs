import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captureApp } from '@lowtolerance/taf/testing'
import app from '../dist/app.js'

for (const profile of ['ansi', 'web']) {
  test(profile + ' keeps the cue and focus across a resize', async () => {
    const steps = [{key:'enter'}, {resize:[20,8]}]
    const active = await captureApp(app, {profile,steps})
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
  assert.match((await captureApp(app, {steps:[{click}]})).text, /2 \/ 4  Verse/)
})
