import type { HotAudioClockState, HotEnemy } from './types';

// Coyote time budgets (seconds) — tibo.dog game-feel vocabulary
export const PARRY_COYOTE_SEC = 0.085;
export const OVERLOAD_COYOTE_SEC = 0.065;

/**
 * Zero-allocation time-domain RMS computation for the arena audio visualizer
 * and Alchemist Spire pulse.
 */
export function computeTimeDomainRmsHot(timeData: Uint8Array): number {
  const len = timeData.length;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const v = (timeData[i] - 128) / 128;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / len);
}

/**
 * Zero-allocation iOS/Safari audio-clock stall detector.
 * Mutates pre-allocated scalar fields on `hotState` instead of allocating `{ t, perf }`.
 * Returns true when a stall kick should be triggered.
 */
export function watchAudioStallHot(
  hotState: HotAudioClockState,
  ctxRunning: boolean,
  ctxCurrentTime: number,
  perfNow: number
): boolean {
  if (!ctxRunning || !hotState.hasStallRef || hotState.stallCtxTime !== ctxCurrentTime) {
    hotState.hasStallRef = true;
    hotState.stallCtxTime = ctxCurrentTime;
    hotState.stallPerf = perfNow;
    return false;
  }
  if (perfNow - hotState.stallPerf > 400 && perfNow - hotState.lastKickPerf > 2000) {
    hotState.hasStallRef = false;
    hotState.lastKickPerf = perfNow;
    return true;
  }
  return false;
}

/**
 * Zero-allocation parry window check with Parry Coyote Time (`coyoteSec`).
 * Returns:
 *   0 = parry closed
 *   1 = normal / perfect parry (t <= strikeAt)
 *   2 = coyote parry (strikeAt < t <= strikeAt + coyoteSec)
 */
export function evaluateEnemyParryWindowHot(
  e: HotEnemy,
  t: number,
  lastTick: number | null,
  bulletTimeRemaining: number,
  coyoteSec: number
): number {
  const scale = bulletTimeRemaining > 0 ? 0.45 : 1.0;
  const strikeAt =
    e.strikeAt != null
      ? e.strikeAt
      : lastTick != null
        ? lastTick + e.attackTimer / scale
        : Infinity;
  if (t > strikeAt + coyoteSec) return 0;
  const active = e.telegraphing || !!e.cuePending;
  if (!active) return 0;
  const cueAt = e.cueAt != null ? e.cueAt : Infinity;
  if (t < cueAt) return 0;
  return t <= strikeAt ? 1 : 2;
}

/**
 * Zero-allocation per-frame enemy audio-clock stepper.
 * Replaces `state.enemies.slice().forEach(...)` in `audioClock.tickEnemies`.
 * Writes results into caller-owned typed arrays:
 *   counts[0] = number of stunned enemies to clear (indices in outClearIndices)
 *   counts[1] = number of enemies needing telegraph (indices in outTelegraphIndices, leads in outTelegraphLeads)
 *   counts[2] = number of enemies ready to commit strike (indices in outStrikeIndices)
 */
export function stepEnemiesAudioClockHot(
  enemies: HotEnemy[],
  now: number,
  dt: number,
  perfNow: number,
  bulletTimeRemaining: number,
  telegraphLead: number,
  lookahead: number,
  strikeCoyoteMs: number,
  outClearIndices: Int32Array,
  outTelegraphIndices: Int32Array,
  outTelegraphLeads: Float64Array,
  outStrikeIndices: Int32Array,
  outCounts: Int32Array
): void {
  const scale = bulletTimeRemaining > 0 ? 0.45 : 1.0;
  const len = enemies.length;
  const maxClear = outClearIndices.length;
  const maxTele = outTelegraphIndices.length;
  const maxStrike = outStrikeIndices.length;

  let clearCount = 0;
  let teleCount = 0;
  let strikeCount = 0;

  for (let i = 0; i < len; i++) {
    const e = enemies[i];
    if (e.stunTimer > 0) {
      if ((e.strikeAt != null || e.cuePending || e.telegraphing) && clearCount < maxClear) {
        outClearIndices[clearCount] = i;
        clearCount += 1;
      }
      continue;
    }

    e.attackTimer -= dt * scale;

    if (e.cuePending && e.cueAt != null && now >= e.cueAt) {
      e.cuePending = false;
      e.telegraphing = true;
    }

    if (!e.telegraphing && !e.cuePending) {
      const lead = (e.attackTimer - telegraphLead) / scale;
      if (lead <= lookahead && teleCount < maxTele) {
        outTelegraphIndices[teleCount] = i;
        outTelegraphLeads[teleCount] = lead;
        teleCount += 1;
      }
    }

    if (e.attackTimer > 0) continue;

    if (e.strikeAt == null) {
      e.strikeAt = now + e.attackTimer / scale;
      e.strikeSeenPerf = perfNow;
    } else if (
      e.strikeSeenPerf != null &&
      perfNow - e.strikeSeenPerf >= strikeCoyoteMs &&
      strikeCount < maxStrike
    ) {
      outStrikeIndices[strikeCount] = i;
      strikeCount += 1;
    }
  }

  outCounts[0] = clearCount;
  outCounts[1] = teleCount;
  outCounts[2] = strikeCount;
}
