import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertProgressiveApp, captureApp } from '@lowtolerance/taf/testing'
import app from '../dist/app.js'

// Check the actual caller output. Plain readers receive only changes after startup.
test('keyboard state, available actions and result survive every tier and grant loss', async () => {
  await assertProgressiveApp(app, {
    steps:[{key:'enter'}, {key:'tab'}, {key:'enter'}], withdrawAfter:1, expectedResult:1,
    check({tier, step, text, semantics, frame}) {
      if (tier !== 'plain' || step < 2)
        assert.ok(text.includes(step === 0 ? 'Count  0' : 'Count  1'))
      if (tier !== 'plain' || step === 0) {
        assert.ok(text.includes('Increment'))
        assert.ok(text.includes('Quit'))
      }
      if (tier === 'plain' && step === 2) assert.match(text, /> button Quit/)
      if (step < 3) assert.equal(semantics.find(item => item.focused)?.label, step < 2 ? 'Increment' : 'Quit')
      if (tier === 'ansi16') assert.match(text, /[┌╔]/)
      if (tier === 'indexed256') assert.ok(frame.fg.includes(87))
      if (tier === 'truecolor' || tier === 'graphics') assert.ok(frame.fg.some(c => c >= 0x1000000))
    }
  })
})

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
