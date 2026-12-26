import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runApp } from '@lowtolerance/taf/runtime'
import { TerminalSession } from '@lowtolerance/taf/session'
import { MemoryTransport } from '@lowtolerance/taf/transport/memory'
import app from '../dist/app.js'

for (const [mouse, cols, rows] of [[false, 40, 12], [true, 20, 8]]) {
  test(mouse ? 'click Increment' : 'press Enter', {timeout:5000}, async t => {
    const wire = new MemoryTransport({cells:true, cols, rows})
    const session = new TerminalSession(wire, {mouse})
    const done = runApp(session, app)
    t.after(async () => {
      session.close()
      await done.catch(() => {})
    })

    const frame = wire.take().at(-1)
    const text = frame.ch.join('')
    assert.match(text, /Count  0/)
    if (mouse) {
      // Locate the button on the rendered screen so layout changes are safe.
      const cell = text.indexOf('Increment')
      assert.ok(cell >= 0)
      for (const action of ['press', 'release']) {
        wire.send({
          kind:'pointer', action, revision:frame.pointerRevision,
          col:cell % frame.cols, row:Math.floor(cell / frame.cols),
          button:0, deltaRows:0, ctrl:false, shift:false, alt:false,
        })
      }
    } else {
      wire.send({name:'enter'})
    }

    wire.send({name:'tab'})
    wire.send({name:'enter'})
    assert.equal(await done, 1)
    assert.ok(wire.take().some(frame => frame.ch.join('').includes('Count  1')))
  })
}
