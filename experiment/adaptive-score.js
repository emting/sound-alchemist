/* Optional F.1 score overlay; never mutates gameplay or suspends a shared context. */
(function (root, factory) {
  const api = factory(root)
  if (typeof module === 'object' && module.exports) module.exports = api
  else if (root) root.AdaptiveScore = api
})(typeof globalThis === 'object' ? globalThis : this, function (root) {
  'use strict'

  const IDS = Object.freeze(['drums', 'bass', 'melody'])
  const MIXES = Object.freeze({
    bass: Object.freeze([0.8, 1, 0]),
    melody: Object.freeze([0.8, 0, 1])
  })
  const DEFAULT_SOURCES = Object.freeze(Object.fromEntries(
    IDS.map(id => [id, 'assets/music/' + id + '.mp3'])))
  const EPSILON = 1e-6
  const validBuild = id => Object.prototype.hasOwnProperty.call(MIXES, id)
  const isElapsed = n => Number.isFinite(n) && n >= 0
  const mod = (n, divisor) => n % divisor
  const nextBoundary = (elapsed, barSec) =>
    (Math.floor((elapsed + EPSILON) / barSec) + 1) * barSec

  function create(options = {}) {
    const bpm = options.bpm ?? 120
    const bars = options.bars ?? 8
    const initialBuild = options.initialBuild ?? 'bass'
    if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240 || !Number.isInteger(bars) ||
        bars < 1 || bars > 64 || !validBuild(initialBuild)) throw new TypeError('Invalid score configuration')
    const barSec = 240 / bpm
    const loopSec = bars * barSec
    const sources = { ...DEFAULT_SOURCES, ...options.sources }
    const fetchAudio = options.fetch ?? (typeof root.fetch === 'function' ? root.fetch.bind(root) : null)
    const contextFactory = options.contextFactory ?? (() => {
      const Context = root.AudioContext || root.webkitAudioContext
      return Context ? new Context() : null
    })
    // H.1: battle time remains authoritative; a suspended renderer must not let the BGM phase run away.
    const followGameClock = options.followGameClock === true
    const MAX_PHASE_DRIFT = 0.15
    const volume = Number.isFinite(options.volume) ? Math.max(0, Math.min(1, options.volume)) : 0.48
    let context = options.context ?? null
    let buffers, master, flight, playing, pending
    let elapsed = 0
    let build = initialBuild
    let muted = Boolean(options.muted)
    let unlocked = false
    let wantsRun = false
    let paused = false
    let failed = null
    let loading = false
    let reanchors = 0

    function disconnect(node) {
      try { node?.disconnect() } catch (_) { /* no-op */ }
    }

    function stopSources() {
      if (!playing) return
      for (const { source, gain } of playing.tracks) {
        try { source.stop() } catch (_) { /* not started or already stopped */ }
        disconnect(source)
        disconnect(gain)
      }
      disconnect(playing.output)
      playing = null
    }

    function fail(reason) {
      failed = reason instanceof Error ? reason.message : String(reason)
      stopSources()
      return false
    }

    function validBuffer(buffer) {
      return Boolean(buffer && Number.isFinite(buffer.duration) &&
        Math.abs(buffer.duration - loopSec) <= 0.045)
    }

    async function loadBuffers() {
      if (options.buffers) {
        return IDS.map(id => {
          const buffer = options.buffers[id]
          if (!validBuffer(buffer)) throw new Error('Invalid stem duration: ' + id)
          return buffer
        })
      }
      if (!fetchAudio) throw new Error('Audio asset fetching unavailable')
      return Promise.all(IDS.map(async id => {
        const url = sources[id]
        if (typeof url !== 'string' || !url.trim()) throw new Error('Missing stem: ' + id)
        const response = await fetchAudio(url)
        if (!response?.ok) throw new Error('Stem unavailable: ' + id)
        const buffer = await context.decodeAudioData(await response.arrayBuffer())
        if (!validBuffer(buffer)) throw new Error('Invalid stem duration: ' + id)
        return buffer
      }))
    }

    function applyPending() {
      if (!pending || !playing || pending === playing.scheduled) return
      const now = context.currentTime
      // Clock anchors are shared by all three sources. Keep a late input for a
      // future downbeat rather than trying to change the mix between downbeats.
      if (!followGameClock && pending.at > elapsed + EPSILON &&
          playing.audioAt + pending.at - playing.gameAt < now + 0.006) {
        pending.at = nextBoundary(playing.gameAt + now + 0.006 - playing.audioAt, barSec)
      }
      const at = Math.max(now, playing.audioAt + pending.at - playing.gameAt)
      for (const [index, { gain }] of playing.tracks.entries()) {
        const param = gain.gain
        param.cancelScheduledValues(now)
        if (playing.mixFrom && now >= playing.mixFrom.at && now < playing.mixFrom.at + 0.03) {
          const { oldMix, newMix } = playing.mixFrom
          const weight = (now - playing.mixFrom.at) / 0.03
          param.setValueAtTime(oldMix[index] * (1 - weight) + newMix[index] * weight, now)
          param.linearRampToValueAtTime(newMix[index], playing.mixFrom.at + 0.03)
        } else {
          param.setValueAtTime(MIXES[build][index], now)
        }
        param.setValueAtTime(MIXES[build][index], at)
        param.linearRampToValueAtTime(MIXES[pending.build][index], at + 0.03)
      }
      playing.scheduled = pending
      playing.mixFrom = { at, oldMix: MIXES[build], newMix: MIXES[pending.build] }
    }

    function startSources() {
      if (playing || !wantsRun || paused || !unlocked || !buffers || failed ||
          (followGameClock && context?.state !== 'running')) return
      const audioAt = context.currentTime + 0.025
      const gameAt = elapsed
      const commonLoopEnd = Math.min(loopSec, ...buffers.map(buffer => buffer.duration))
      const offset = mod(elapsed, commonLoopEnd)
      playing = { tracks: [], audioAt, gameAt, scheduled: null, mixFrom: null }
      try {
        if (!master) {
          master = context.createGain()
          master.gain.setValueAtTime(muted ? 0 : volume, context.currentTime)
          master.connect(options.destination ?? context.destination)
        }
        if (followGameClock) {
          const output = context.createGain()
          playing.output = output
          output.gain.setValueAtTime(0, audioAt)
          output.gain.linearRampToValueAtTime(1, audioAt + 0.02)
          output.connect(master)
        }
        for (const [index, buffer] of buffers.entries()) {
          const source = context.createBufferSource()
          const gain = context.createGain()
          playing.tracks.push({ source, gain })
          source.buffer = buffer
          source.loop = true
          source.loopStart = 0
          source.loopEnd = commonLoopEnd
          gain.gain.setValueAtTime(MIXES[build][index], context.currentTime)
          source.connect(gain)
          gain.connect(playing.output ?? master)
          // Loop window and start offset are identical for each stem.
          source.start(audioAt, offset)
        }
        applyPending()
      } catch (error) { fail(error) }
    }

    function reconcileAudioClock() {
      if (!followGameClock || !playing) return
      if (context.state !== 'running') {
        stopSources()
        return
      }
      const audioElapsed = playing.gameAt + context.currentTime - playing.audioAt
      if (Math.abs(audioElapsed - elapsed) < MAX_PHASE_DRIFT) return
      // Discard stale gain events with their stopped sources. The latest pending selection
      // retains its game-time bar and is rescheduled from the new audio anchor.
      stopSources()
      reanchors++
    }

    function advance(next) {
      if (isElapsed(next) && next >= elapsed) elapsed = next
      if (pending && elapsed + EPSILON >= pending.at) {
        build = pending.build
        pending = null
      }
    }

    async function unlock() {
      if (flight) return flight
      loading = true
      failed = null
      const work = (async () => {
        try {
          context ||= contextFactory()
          if (!context) return fail('Web Audio unavailable')
          // Invoke directly in the user-gesture stack, before fetch/decode.
          if (context.state !== 'running' && typeof context.resume === 'function') await context.resume()
          if (context.state !== 'running') return fail('Web Audio is not running')
          unlocked = true
          buffers ||= await loadBuffers()
          startSources()
          return !failed
        } catch (error) {
          unlocked = false
          return fail(error)
        }
      })()
      flight = work
      try { return await work } finally { flight = null; loading = false }
    }

    function tick(next) {
      if (!isElapsed(next) || paused) return snapshot()
      wantsRun = true
      advance(next)
      reconcileAudioClock()
      startSources()
      return snapshot()
    }

    function select(id, next) {
      if (!validBuild(id)) return false
      if (!paused) advance(next)
      if (!wantsRun && !paused) {
        build = id
        pending = null
        return true
      }
      pending = { build: id, at: nextBoundary(elapsed, barSec) }
      if (!paused) {
        reconcileAudioClock()
        startSources()
      }
      try { applyPending() } catch (error) { fail(error) }
      return true
    }

    function setMuted(value) {
      muted = Boolean(value)
      if (!master || failed) return
      try {
        const now = context.currentTime
        const param = master.gain
        param.cancelScheduledValues(now)
        param.setTargetAtTime(muted ? 0 : volume, now, 0.018)
      } catch (error) { fail(error) }
    }

    function pause(next) {
      if (!paused) advance(next)
      paused = true
      stopSources()
    }

    function resume(next) {
      if (!paused && wantsRun) return tick(next)
      advance(next)
      paused = false
      wantsRun = true
      startSources()
      return snapshot()
    }

    function stop() {
      stopSources()
      disconnect(master)
      master = null
      elapsed = 0
      build = initialBuild
      pending = null
      wantsRun = false
      paused = false
      reanchors = 0
    }

    function snapshot() {
      return {
        status: failed ? 'unavailable' : loading ? 'loading' :
          followGameClock && unlocked && wantsRun && !paused && context?.state !== 'running' ? 'interrupted' : playing ? 'playing' :
          paused ? 'paused' : buffers ? 'ready' : 'locked',
        error: failed, unlocked, muted, elapsed, build, bar: Math.floor((elapsed + EPSILON) / barSec) + 1,
        barSec, bpm, loopSec, reanchors, pending: pending ? { ...pending } : null
      }
    }

    return { unlock, tick, select, setMuted, pause, resume, stop, snapshot }
  }

  return { create, DEFAULT_SOURCES, nextBoundary }
})
