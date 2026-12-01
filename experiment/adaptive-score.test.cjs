const { test } = require('node:test')
const assert = require('node:assert/strict')
const { create, DEFAULT_SOURCES, nextBoundary } = require('./adaptive-score.js')

function mockAudio(state = 'running') {
  const events = []
  const sources = []
  const audio = {
    state,
    currentTime: 10,
    destination: { kind: 'destination' },
    events, sources,
    resume() { events.push(['resume']); this.state = 'running'; return Promise.resolve() },
    suspend() { throw Error('must never suspend shared context') },
    createBufferSource() {
      const source = { start(when, offset) { this.starts = [when, offset] },
        stop() { this.stopped = true }, connect(node) { this.node = node }, disconnect() {} }
      sources.push(source)
      return source
    },
    createGain() {
      const list = []
      const append = name => (...values) => list.push([name, ...values])
      return { list, connect() {}, disconnect() {}, gain: {
        setValueAtTime: append('set'), linearRampToValueAtTime: append('ramp'),
        cancelScheduledValues: append('cancel'), setTargetAtTime: append('target')
      } }
    },
    decodeAudioData(buffer) { return Promise.resolve(buffer) }
  }
  return audio
}
const buffers = { drums: { duration: 16 }, bass: { duration: 16 }, melody: { duration: 16 } }
const make = (ctx, options = {}) => create({ context: ctx, buffers, ...options })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
const gainEvents = (ctx, n) => ctx.sources[n].node.list

test('unlock before tick is silent; selecting first build before start applies immediately', async () => {
  const ctx = mockAudio('suspended')
  const score = make(ctx)
  score.select('melody')
  assert.equal(score.snapshot().build, 'melody')
  assert.equal(score.snapshot().pending, null)
  assert.equal(await score.unlock(), true)
  assert.deepEqual(ctx.events, [['resume']])
  assert.equal(score.snapshot().status, 'ready')
  assert.equal(ctx.sources.length, 0)
  score.tick(0)
  assert.deepEqual(ctx.sources.map(s => s.starts), [[10.025, 0], [10.025, 0], [10.025, 0]])
  assert.deepEqual(ctx.sources.map(s => s.loopEnd), [16, 16, 16])
  assert.deepEqual(ctx.sources.map(s => s.node.list[0][1]), [0.8, 0, 1])
})
test('start with late fetch catches up to game phase; three stems begin at same offset', async () => {
  const ctx = mockAudio()
  let complete
  const deferred = new Promise(resolve => { complete = resolve })
  const seen = []
  const score = create({ context: ctx, fetch: async url => {
    seen.push(url); await deferred; return { ok: true, arrayBuffer: () => buffers.drums }
  } })
  score.tick(5.25)
  const unlock = score.unlock()
  score.tick(19.125)
  complete()
  assert.equal(await unlock, true)
  assert.deepEqual(seen, Object.values(DEFAULT_SOURCES))
  assert.deepEqual(ctx.sources.map(s => s.starts), [[10.025, 3.125], [10.025, 3.125], [10.025, 3.125]])
})
test('switch schedules common next downbeat; active build waits for boundary', async () => {
  const ctx = mockAudio()
  const score = make(ctx)
  await score.unlock()
  score.tick(0)
  ctx.currentTime = 11.25
  score.tick(1.25)
  score.select('melody')
  assert.deepEqual(score.snapshot().pending, { build: 'melody', at: 2 })
  assert.equal(score.snapshot().bar, 1)
  near(gainEvents(ctx, 1).at(-2)[2], 12.025)
  near(gainEvents(ctx, 2).at(-2)[2], 12.025)
  assert.equal(gainEvents(ctx, 1).at(-1)[1], 0)
  assert.equal(gainEvents(ctx, 2).at(-1)[1], 1)
  near(gainEvents(ctx, 2).at(-1)[2], 12.055)
  assert.equal(score.tick(1.999).build, 'bass')
  assert.equal(score.tick(2).build, 'melody')
  assert.equal(score.snapshot().pending, null)
  assert.equal(score.snapshot().bar, 2)
})
test('latest choice replaces earlier scheduled choice without adding sources', async () => {
  const ctx = mockAudio()
  const score = make(ctx)
  score.tick(0)
  await score.unlock()
  ctx.currentTime = 10.5
  score.select('melody', 0.5)
  ctx.currentTime = 10.75
  score.select('bass', 0.75)
  assert.deepEqual(score.snapshot().pending, { build: 'bass', at: 2 })
  assert.deepEqual(gainEvents(ctx, 2).slice(-4).map(e => [e[0], e[1]]),
    [['cancel', 10.75], ['set', 0], ['set', 0], ['ramp', 0]])
  assert.equal(ctx.sources.length, 3)
})
test('pause freezes logical state, resumes at frozen phase and never duplicates active sources', async () => {
  const ctx = mockAudio()
  const score = make(ctx)
  await score.unlock()
  score.tick(0.5)
  score.select('melody', 0.8)
  score.pause(1.25)
  assert.equal(score.snapshot().status, 'paused')
  assert.equal(score.tick(12).elapsed, 1.25)
  assert.ok(ctx.sources.every(s => s.stopped))
  ctx.currentTime = 28
  score.resume()
  score.resume()
  assert.equal(ctx.sources.length, 6)
  assert.equal(ctx.sources.filter(s => !s.stopped).length, 3)
  assert.deepEqual(ctx.sources.slice(-3).map(s => s.starts), [[28.025, 1.25], [28.025, 1.25], [28.025, 1.25]])
  near(gainEvents(ctx, 5).at(-2)[2], 28.775)
  assert.equal(score.tick(2).build, 'melody')
  score.stop()
  assert.ok(ctx.sources.every(s => s.stopped))
  assert.equal(score.snapshot().elapsed, 0)
  assert.equal(score.snapshot().build, 'bass')
  assert.equal(score.snapshot().status, 'ready')
})
test('muting does not stop transport or logical build queue', async () => {
  const ctx = mockAudio()
  const score = make(ctx)
  score.setMuted(true)
  await score.unlock()
  score.tick(0)
  score.select('melody', 0.15)
  assert.equal(score.tick(2).build, 'melody')
  assert.equal(score.snapshot().muted, true)
  assert.equal(ctx.sources.filter(s => !s.stopped).length, 3)
  score.setMuted(false)
  assert.equal(score.snapshot().muted, false)
  assert.equal(ctx.sources.length, 3)
})
test('missing asset and API degrade silently while build and tick remain functional', async () => {
  const ctx = mockAudio()
  const score = create({ context: ctx, fetch: async () => ({ ok: false }) })
  score.tick(0)
  assert.equal(await score.unlock(), false)
  assert.equal(score.snapshot().status, 'unavailable')
  assert.match(score.snapshot().error, /Stem unavailable/)
  assert.equal(ctx.sources.length, 0)
  score.select('melody', 3.75)
  assert.equal(score.tick(4).build, 'melody')
  const unsupported = create({ contextFactory: () => null })
  assert.equal(await unsupported.unlock(), false)
  assert.match(unsupported.snapshot().error, /unavailable/)
})
test('validation rejects malformed build, clock, and incompatible file durations', async () => {
  assert.equal(nextBoundary(2, 2), 4)
  assert.throws(() => create({ bars: 0 }), /Invalid/)
  const ctx = mockAudio()
  const score = make(ctx, { buffers: { ...buffers, melody: { duration: 14 } } })
  assert.equal(await score.unlock(), false)
  assert.match(score.snapshot().error, /Invalid stem duration: melody/)
  assert.equal(score.select('toString'), false)
  score.tick(3)
  assert.equal(score.tick(-1).elapsed, 3)
  assert.equal(score.tick(1).elapsed, 3)
})
test('stop during pending decode does not restart stale run', async () => {
  const ctx = mockAudio()
  let complete
  const deferred = new Promise(resolve => { complete = resolve })
  const score = create({ context: ctx, fetch: async () => {
    await deferred; return { ok: true, arrayBuffer: () => buffers.drums }
  } })
  score.tick(1)
  const pending = score.unlock()
  score.stop()
  complete()
  assert.equal(await pending, true)
  assert.equal(ctx.sources.length, 0)
  assert.equal(score.snapshot().status, 'ready')
})

test('H.1 re-anchors three stems after a browser stall; next choice stays on the next game bar', async () => {
  const ctx = mockAudio(), score = make(ctx, { followGameClock: true })
  await score.unlock(); score.tick(0)
  ctx.currentTime = 15.4; score.tick(1.85); score.select('melody')
  assert.deepEqual(score.snapshot().pending, { build: 'melody', at: 2 })
  assert.equal(score.snapshot().reanchors, 1)
  assert.equal(ctx.sources.filter(s => !s.stopped).length, 3)
  assert.ok(ctx.sources.slice(0,3).every(s => s.stopped))
  for (const s of ctx.sources.slice(3)) { near(s.starts[0], 15.425); near(s.starts[1], 1.85) }
  near(gainEvents(ctx,5).at(-1)[2], 15.605)
  ctx.currentTime = 15.7; assert.equal(score.tick(2.15).build,'melody')
  assert.equal(score.snapshot().pending,null)
  assert.equal(score.snapshot().reanchors,1)
})

test('H.1 rebases an already scheduled change across the 16-second loop and pause without replaying it', async () => {
  const ctx=mockAudio(), score=make(ctx,{followGameClock:true})
  await score.unlock(); score.tick(15.6)
  ctx.currentTime=10.2; score.tick(15.8); score.select('melody')
  assert.equal(score.snapshot().pending.at,16)
  ctx.currentTime=12.1; score.tick(15.9)
  assert.equal(score.snapshot().build,'bass')
  assert.equal(score.snapshot().pending.at,16)
  near(ctx.sources[3].starts[1],15.9)
  score.pause(15.95)
  ctx.currentTime=18
  assert.equal(score.tick(21).elapsed,15.95)
  score.resume(15.95)
  near(ctx.sources[6].starts[1],15.95)
  ctx.currentTime=18.12
  assert.equal(score.tick(16.07).build,'melody')
  assert.equal(score.snapshot().pending,null)
  assert.equal(ctx.sources.filter(s=>!s.stopped).length,3)
  score.stop()
  assert.equal(score.snapshot().reanchors,0)
})

test('H.1 treats interrupted audio as silent until Web Audio resumes; battle-time queue remains authoritative', async () => {
  const ctx=mockAudio(), score=make(ctx,{followGameClock:true})
  await score.unlock(); score.tick(5.6)
  score.select('melody')
  ctx.state='interrupted'
  assert.equal(score.tick(6.11).build,'melody')
  assert.equal(score.snapshot().status,'interrupted')
  assert.equal(ctx.sources.filter(s=>!s.stopped).length,0)
  score.tick(6.2)
  assert.equal(ctx.sources.length,3)
  await score.unlock()
  assert.deepEqual(ctx.sources.slice(3).map(s=>s.node.list[0][1]),[.8,0,1])
  assert.equal(score.snapshot().status,'playing')
})
