const assert = require('node:assert/strict')
const { test } = require('node:test')
const create = require('./resonance.js')
const targets = [{ lane: 1, hp: 20, x: .4 }]
const frame = { playing: true, lane: 1, enemies: targets }
function arm(run) { for (const id of ['C01','C02','C01','C02']) run.chargeCard(id) }

test('casting consumes score time without consuming armed recipe; next eligible beat fires once', () => {
  const run = create({ mode:'triad' }); arm(run)
  assert.equal(run.advance(1.9, { ...frame, allowProc: false }), null)
  assert.equal(run.snapshot().beat, 3)
  assert.equal(run.snapshot().charge.bass, 2)
  assert.equal(run.advance(.1, frame).beat, 4)
  assert.equal(run.advance(.5, frame), null)
  assert.equal(run.snapshot().charge.bass, 0)
})
test('pause consumes neither score beats nor charges', () => {
  const run = create({ mode:'triad' }); arm(run)
  run.advance(.4, { ...frame, allowProc: false })
  assert.equal(run.advance(30, { ...frame, playing: false }), null)
  assert.equal(run.snapshot().beat, 0)
  assert.equal(run.advance(.1, frame).beat, 1)
})
