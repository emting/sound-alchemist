'use strict'

/** Create an isolated beat clock and charge bank for one lane-game run. */
const createSoundResonance = (() => {
  const BPM = 120
  const SECONDS_PER_BEAT = 60 / BPM
  const FULL_CHARGE = 2
  const GLOBAL_COOLDOWN = 2
  const BAND_LABELS = Object.freeze({ bass: '低頻', mid: '中頻', treble: '高頻' })
  const CARD_BANDS = {
    C01: 'mid', C02: 'bass', C03: 'treble', C04: 'mid',
    A01: 'treble', A02: 'mid', A03: 'bass', A04: 'bass', A05: 'mid', A06: 'treble', A07: 'mid',
    S01: 'bass', S02: 'treble', S03: 'treble', S04: 'mid', S05: 'mid', S06: 'bass', S07: 'bass',
    M01: 'mid', M02: 'mid', M03: 'treble', M04: 'treble', M05: 'treble', M06: 'bass',
    F01: 'mid', F02: 'treble', F03: 'mid', F04: 'bass', F05: 'bass', F06: 'treble'
  }
  // 同一拍以此順序決勝。連鎖優先命中所選聲道，再往其他聲道延伸。
  const RECIPES = [
    { name: '脈衝鎖定', bands: ['bass', 'mid'], cooldown: 4, selectedLaneOnly: true, minTargets: 1, damage: [6, 6, 6, 6], multiplier: 1.5 },
    { name: '泛音連鎖', bands: ['mid', 'treble'], cooldown: 3, selectedLaneOnly: false, minTargets: 2, damage: [8, 5, 3], multiplier: 1 },
    { name: '高頻穿刺', bands: ['bass', 'treble'], cooldown: 3, selectedLaneOnly: true, minTargets: 1, damage: [16], multiplier: 1 }
  ]

  /** @param {string} cardId @returns {string | null} */
  function bandForCard(cardId) {
    return typeof cardId === 'string' && Object.hasOwn(CARD_BANDS, cardId) ? CARD_BANDS[cardId] : null
  }

  /** @param {number} lane @returns {boolean} */
  function isLane(lane) {
    return Number.isInteger(lane) && lane >= 0 && lane <= 2
  }

  return function create({ mode = 'pairs' } = {}) {
    const burst = { name: '全頻爆發', bands: Object.keys(BAND_LABELS), cooldown: 8, onePerLane: true, minTargets: 1, damage: [11, 11, 11], multiplier: 1 }
    const triad = mode === 'triad'
    const recipes = triad ? [burst, ...RECIPES] : RECIPES
    let run

    function reset() {
      run = {
        beat: 0, remainder: 0, nextGlobalBeat: 1, lastBand: null, holdUntil: null,
        charge: { bass: 0, mid: 0, treble: 0 }, nextRecipeBeat: recipes.map(() => 1)
      }
    }

    /** @param {string} cardId */
    function chargeCard(cardId) {
      const band = bandForCard(cardId)
      if (!band) return
      run.charge[band] = Math.min(FULL_CHARGE, run.charge[band] + 1)
      run.lastBand = band
    }

    /**
     * Advance playing time and plan at most one proc. The host applies hits and runs cleanup.
     * @param {number} dt Seconds since the last simulation frame.
     * @param {{playing: boolean, allowProc?: boolean, lane: number, enemies: Array<{lane: number, hp: number, x: number}>}} frame
     */
    function advance(dt, { playing, allowProc = true, lane, enemies }) {
      if (!playing || !Number.isFinite(dt) || dt <= 0) return null
      const elapsed = run.remainder + dt / SECONDS_PER_BEAT
      if (!Number.isFinite(elapsed) || elapsed > Number.MAX_SAFE_INTEGER - run.beat) return null
      // 吸收浮點累加造成的整拍誤差，不把誤差帶進下一拍。
      const crossed = Math.floor(elapsed + 1e-12)
      run.remainder = Math.max(0, elapsed - crossed)
      if (!crossed) return null

      const firstBeat = run.beat + 1
      run.beat += crossed
      if (!allowProc || run.beat < run.nextGlobalBeat || !isLane(lane) || !Array.isArray(enemies)) return null
      const live = enemies.filter(enemy => enemy && Number.isFinite(enemy.hp) && enemy.hp > 0 &&
        isLane(enemy.lane) && Number.isFinite(enemy.x))
      live.sort((a, b) => Number(b.lane === lane) - Number(a.lane === lane) || a.x - b.x)

      let proc = null
      recipes.forEach((recipe, index) => {
        const beat = Math.max(firstBeat, run.nextGlobalBeat, run.nextRecipeBeat[index])
        if (beat > run.beat || (proc && beat >= proc.beat) || !isCharged(recipe)) return
        const targets = recipe.onePerLane
          ? live.filter((enemy, i) => live.findIndex(first => first.lane === enemy.lane) === i)
          : recipe.selectedLaneOnly ? live.filter(enemy => enemy.lane === lane) : live
        if (targets.length < recipe.minTargets) return
        const hits = targets.slice(0, recipe.damage.length).map((enemy, hitIndex) => ({
          enemy, damage: recipe.damage[hitIndex] * recipe.multiplier
        }))
        proc = { index, beat, name: recipe.name, hits }
      })
      if (!proc) return null

      const recipe = recipes[proc.index]
      if (triad && proc.index !== 0 && run.nextRecipeBeat[0] <= proc.beat &&
          burst.bands.every(band => run.charge[band] >= 1) && !isCharged(burst)) {
        // Reserve once for an almost-assembled triad, not for specialists or a burst on cooldown.
        run.holdUntil ??= proc.beat + 4
        if (run.beat < run.holdUntil) return null
        proc.beat = Math.max(proc.beat, run.holdUntil)
      }
      run.holdUntil = null
      for (const band of recipe.bands) run.charge[band] -= FULL_CHARGE
      run.nextRecipeBeat[proc.index] = proc.beat + recipe.cooldown
      run.nextGlobalBeat = proc.beat + GLOBAL_COOLDOWN
      return { beat: proc.beat, name: proc.name, hits: proc.hits }
    }

    /** @param {{bands: string[]}} recipe @returns {boolean} */
    function isCharged(recipe) {
      return recipe.bands.every(band => run.charge[band] === FULL_CHARGE)
    }

    function snapshot() {
      return {
        beat: run.beat, charge: { ...run.charge }, lastBand: run.lastBand,
        armed: recipes.filter(isCharged).map(recipe => recipe.name),
        holding: run.holdUntil !== null && run.beat < run.holdUntil
      }
    }

    reset()
    return { advance, bandForCard, bandLabels: BAND_LABELS, chargeCard, fullCharge: FULL_CHARGE, reset, snapshot }
  }
})()

if (typeof module === 'object' && module.exports) module.exports = createSoundResonance
