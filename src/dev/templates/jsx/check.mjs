import assert from 'node:assert/strict'
import { test } from 'node:test'
import { captureApp } from '@lowtolerance/taf/testing'
import app from '../dist/app.js'

for (const profile of ['ansi', 'web']) {
  test(profile + ' increments once and quits', async () => {
    const steps = [{key:'enter'}, {resize:[40,12]}]
    const active = await captureApp(app, {profile,steps})
    assert.match(active.text, /Count  1/)
    const end = await captureApp(app, {profile,steps:[...steps, {key:'tab'}, {key:'enter'}]})
    assert.equal(end.result, 1)
  })
}

test('click Increment at compact size', async () => {
  const options = {cols:20, rows:8}
  const {frame} = await captureApp(app, options)
  const i = frame.ch.join('').indexOf('Increment')
  assert.ok(i >= 0)
  const click = [i % frame.cols, Math.floor(i / frame.cols)]
  const next = await captureApp(app, {...options, steps:[{click}]})
  assert.match(next.text, /Count  1/)
})
