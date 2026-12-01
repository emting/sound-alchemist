const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { createContext, runInContext } = require('node:vm')
const createResonance = require('./resonance.js')

const html = readFileSync(join(__dirname, '../sound_alchemist.html'), 'utf8')
const engineSource = readFileSync(join(__dirname, 'resonance.js'), 'utf8')
const inlineScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1])
const bass = 'C02'
const mid = 'C01'
const treble = 'A01'

function arm(run, ...cardIds) {
  for (const cardId of cardIds) {
    run.chargeCard(cardId)
    run.chargeCard(cardId)
  }
}

function enemy(lane, x, hp = 30) {
  return { lane, x, hp }
}

function advance(run, dt = 0.5, enemies = [enemy(1, 0.3), enemy(2, 0.2)]) {
  return run.advance(dt, { playing: true, lane: 1, enemies })
}

test('Pulse Lock applies 1.5x damage to up to four enemies in the selected lane', () => {
  const run = createResonance()
  arm(run, bass, mid)
  const targets = [0.2, 0.3, 0.4, 0.5, 0.6].map(x => enemy(1, x))
  const proc = advance(run, 0.5, [...targets].reverse().concat(enemy(0, 0.1)))
  assert.equal(proc.name, '脈衝鎖定')
  assert.deepEqual(proc.hits, targets.slice(0, 4).map(enemy => ({ enemy, damage: 9 })))
  assert.equal(targets[0].hp, 30, 'the host owns HP changes')
})

test('Harmonic Chain starts in the selected lane and distributes 8/5/3 across targets', () => {
  const run = createResonance()
  arm(run, mid, treble)
  const first = enemy(1, 0.6)
  const second = enemy(2, 0.3)
  const third = enemy(0, 0.4)
  const proc = advance(run, 0.5, [third, first, enemy(0, 0.2, 0), second])
  assert.equal(proc.name, '泛音連鎖')
  assert.deepEqual(proc.hits.map(hit => hit.enemy), [first, second, third])
  assert.deepEqual(proc.hits.map(hit => hit.damage), [8, 5, 3])
})

test('Treble Pierce focuses 16 damage on the front enemy in the selected lane', () => {
  const run = createResonance()
  arm(run, bass, treble)
  const front = enemy(1, 0.3)
  const proc = advance(run, 0.5, [enemy(1, 0.6), enemy(0, 0.2), front])
  assert.equal(proc.name, '高頻穿刺')
  assert.deepEqual(proc.hits, [{ enemy: front, damage: 16 }])
})

test('invalid cards, times, lane and enemies cannot manufacture a proc', () => {
  const run = createResonance()
  for (const id of [null, 123, '__proto__', 'constructor', 'unknown']) {
    assert.equal(run.bandForCard(id), null)
    run.chargeCard(id)
  }
  assert.deepEqual(run.snapshot().charge, { bass: 0, mid: 0, treble: 0 })
  arm(run, bass, mid)
  for (const dt of [-1, 0, NaN, Infinity, Number.MAX_VALUE, '0.5']) assert.equal(advance(run, dt), null)
  assert.equal(run.snapshot().beat, 0)
  assert.equal(run.advance(0.5, { playing: true, lane: 3, enemies: [enemy(3, 0.2)] }), null)
  assert.equal(advance(run, 0.5, [null, enemy(1, NaN), enemy(1, 0.1, Infinity)]), null)
  assert.equal(run.advance(0.5, { playing: true, lane: 1, enemies: null }), null)
  assert.equal(advance(run).beat, 4)
})

test('three charged bands follow pair priority and share a two-beat throttle', () => {
  const run = createResonance()
  arm(run, bass, mid, treble, treble)
  assert.equal(advance(run).name, '脈衝鎖定')
  assert.deepEqual(run.snapshot().charge, { bass: 0, mid: 0, treble: 2 })
  arm(run, mid)
  assert.equal(advance(run, 0.1), null)
  assert.equal(advance(run, 0.4), null)
  assert.equal(advance(run).name, '泛音連鎖')
})

test('no targets means no charge or cooldown spent; a valid lower-priority pair can win', () => {
  const run = createResonance()
  arm(run, bass, mid, treble)
  assert.equal(advance(run, 0.5, [enemy(0, 0.3)]), null)
  assert.deepEqual(run.snapshot().charge, { bass: 2, mid: 2, treble: 2 })
  assert.equal(advance(run, 0.5, [enemy(0, 0.3), enemy(2, 0.4)]).name, '泛音連鎖')
  assert.equal(run.snapshot().charge.bass, 2)
})

test('Pulse Lock can fire again four beats after its successful proc', () => {
  const run = createResonance()
  arm(run, bass, mid)
  assert.equal(advance(run).beat, 1)
  arm(run, bass, mid)
  for (let beat = 2; beat <= 4; beat++) assert.equal(advance(run), null)
  assert.equal(advance(run).beat, 5)
})

test('fractional time and batches preserve beat boundaries without repeated procs', () => {
  const run = createResonance()
  arm(run, mid, treble)
  for (let frame = 0; frame < 29; frame++) assert.equal(advance(run, 1 / 60), null)
  assert.equal(advance(run, 1 / 60).beat, 1)
  arm(run, mid, treble)
  assert.equal(advance(run, 2).beat, 4)
  assert.equal(run.snapshot().beat, 5)
  assert.equal(advance(run, 0.499999), null)
  assert.equal(run.snapshot().beat, 5)
  assert.equal(advance(run, 0.000001), null)
  assert.equal(run.snapshot().beat, 6)
})

test('pause discards time and reset clears charge, cooldowns and fractional progress', () => {
  const run = createResonance()
  arm(run, bass, mid)
  advance(run, 0.25)
  assert.equal(run.advance(120, { playing: false }), null)
  assert.equal(run.snapshot().beat, 0)
  assert.equal(advance(run, 0.25).beat, 1)
  advance(run, 0.4)
  arm(run, bass, mid)
  run.reset()
  assert.deepEqual(run.snapshot(), createResonance().snapshot())
  arm(run, bass, mid)
  assert.equal(advance(run, 0.1), null)
  assert.equal(advance(run, 0.4).beat, 1)
})

test('CommonJS engine runs with no browser globals, clock, network or global writes', () => {
  const sandbox = createContext({ module: { exports: {} } })
  for (const name of ['window', 'document', 'AudioContext', 'performance', 'fetch', 'XMLHttpRequest', 'WebSocket']) {
    Object.defineProperty(sandbox, name, { get() { throw new Error(`Unexpected ${name} access`) } })
  }
  const globals = Reflect.ownKeys(sandbox)
  runInContext(engineSource, sandbox)
  const run = sandbox.module.exports()
  arm(run, bass, mid)
  assert.equal(advance(run).beat, 1)
  assert.deepEqual(Reflect.ownKeys(sandbox), globals)
})

function gamePage(search) {
  const elements = new Map()
  const listeners = {}
  const loaded = []
  const panel = []
  let now = 0
  function element() {
    const classes = new Set(['hidden'])
    return {
      style: {}, addEventListener(type, fn) { this[type] = fn }, appendChild() {}, toggleAttribute() {},
      getContext() { return {} },
      classList: {
        contains: name => classes.has(name), add: (...names) => names.forEach(name => classes.add(name)),
        remove: (...names) => names.forEach(name => classes.delete(name)),
        toggle: (name, on) => on ? classes.add(name) : classes.delete(name)
      }
    }
  }
  function byId(id) {
    if (!elements.has(id)) elements.set(id, element())
    return elements.get(id)
  }
  const document = {
    hidden: false, createElement: element, getElementById: byId,
    querySelector: () => ({ prepend: node => panel.push(node), toggleAttribute() {} }),
    querySelectorAll: selectors => selectors.split(', ').map(selector => byId(selector.slice(1))),
    head: { appendChild: script => loaded.push(script) },
    addEventListener: (type, fn) => { listeners[type] = fn }
  }
  const context = createContext({
    document, URLSearchParams, location: { protocol: 'file:', search }, window: { matchMedia: () => ({}) },
    getComputedStyle: () => ({ getPropertyValue: () => '' }), performance: { now: () => now },
    setTimeout() {}, clearTimeout() {}, requestAnimationFrame() {}
  })
  const run = code => runInContext(code, context)
  inlineScripts.forEach(run)
  for (const script of loaded) {
    assert.equal(script.src, './experiment/resonance.js')
    run(engineSource)
    script.load()
  }
  return { run, loaded, panel, document, listeners, setTime: time => { now = time } }
}

test('inline scripts parse, and default or non-1 URLs load no experiment script or HUD', () => {
  for (const search of ['', '?resonance=0', '?resonance=true']) {
    const page = gamePage(search)
    assert.equal(page.loaded.length, 0)
    assert.equal(page.panel.length, 0)
    assert.equal(page.run('resonance'), null)
    page.run("state.enemies = [{ lane: 1, x: 0.3, hp: 30 }]; executeCardEffect(ALL_CARDS[0], true)")
    assert.equal(page.run('state.enemies[0].hp'), 14)
    assert.equal(page.run('state.combo'), 1)
  }
})

test('opt-in tags all actual cards and tracks real resolutions while muted', () => {
  const page = gamePage('?resonance=1')
  const { run, panel } = page
  assert.equal(panel.length, 1)
  assert.ok(run('ALL_CARDS.every(card => resonance.bandForCard(card.id))'))
  run('updateResonance(0.5)')
  assert.match(panel[0].textContent, /低頻 0\/2 · 中頻 0\/2 · 高頻 0\/2/)
  run('executeCardEffect(ALL_CARDS[0], true)')
  assert.equal(run('resonance.snapshot().charge.mid'), 0, 'start gate blocks charge')
  run('beginTutorial(); executeCardEffect(ALL_CARDS[0], true)')
  assert.equal(run('resonance.snapshot().charge.mid'), 0, 'tutorial does not charge')
  run('finishTutorial(null); audio.muted = true; state.hand = [ALL_CARDS[0]]; initiateCardCast(0); updateResonance(0)')
  assert.equal(run('resonance.snapshot().charge.mid'), 1)
  assert.match(panel[0].textContent, /中頻 1\/2.*上張 中頻/)
})

test('the frame loop freezes during a held cast and a successful release charges its band', () => {
  const { run, setTime } = gamePage('?resonance=1')
  run('spawnInitialWave(); drawGame = () => {}; audio.muted = true; state.hand = [ALL_CARDS[1]]; initiateCardCast(0)')
  assert.ok(run('state.activeCast'))
  for (let time = 100; time <= 600; time += 100) {
    setTime(time)
    run(`gameLoop(${time})`)
  }
  assert.equal(run('resonance.snapshot().beat'), 0)
  assert.equal(run('resonance.snapshot().charge.bass'), 0)
  setTime(660)
  run('releaseActiveCast(); gameLoop(660)')
  assert.equal(run('state.activeCast'), null)
  assert.equal(run('resonance.snapshot().charge.bass'), 1)
  for (let time = 760; time <= 1160; time += 100) {
    setTime(time)
    run(`gameLoop(${time})`)
  }
  assert.equal(run('resonance.snapshot().beat'), 1)
})

test('live HP cleanup opens rewards and new waves preserve charge until restart', () => {
  const page = gamePage('?resonance=1')
  const { run, panel, document, listeners } = page
  run(`
    spawnInitialWave();
    state.enemies = [{ lane: 1, x: 0.3, hp: 9 }];
    for (const id of ['C02', 'C02', 'C01', 'C01', 'A01']) resonance.chargeCard(id);
    updateResonance(0);
    updateResonance(0.25);
    state.activeCast = { card: ALL_CARDS[1] };
    updateResonance(10);
  `)
  assert.match(panel[0].textContent, /詠唱 \+1 低頻/)
  run("state.activeCast = null; document.getElementById('shopModal').classList.remove('hidden'); updateResonance(10)")
  assert.equal(run('resonance.snapshot().beat'), 0)
  run("document.getElementById('shopModal').classList.add('hidden'); updateResonance(10)")
  document.hidden = true
  listeners.visibilitychange()
  run('updateResonance(10)')
  document.hidden = false
  listeners.visibilitychange()
  run('updateResonance(10)')
  assert.equal(run('resonance.snapshot().beat'), 0)
  run('updateResonance(0.25)')
  assert.equal(run('state.enemies.length'), 0)
  assert.equal(run('state.totalKills'), 1)
  assert.equal(run('state.rewardPending'), true)
  assert.match(panel[0].textContent, /脈衝鎖定 · 1 敵 \/ 9 傷/)
  run('updateResonance(10); advanceToNextWave(); updateResonance(10)')
  assert.equal(run('resonance.snapshot().beat'), 1)
  assert.equal(run('state.wave'), 2)
  assert.equal(run('resonance.snapshot().charge.treble'), 1)
  run('state.gameOver = true; updateResonance(10)')
  assert.equal(run('resonance.snapshot().beat'), 1)
  run('restartFullGame(); updateResonance(0.5)')
  assert.equal(run('resonance.snapshot().beat'), 0)
  assert.match(panel[0].textContent, /低頻 0\/2 · 中頻 0\/2 · 高頻 0\/2/)
  assert.doesNotMatch(panel[0].textContent, /脈衝鎖定/)
})
