import type {
  HotAudioClockState,
  HotFeelState,
  HotScratchBuffers,
} from './types';

export const HOT_MAX_ENEMIES = 256;
export const HOT_MAX_ARCS = 1024;
export const HOT_MAX_IMPACTS = 128;
export const HOT_IMPACT_RAY_COUNT = 16;

export function createAudioClockHotState(): HotAudioClockState {
  return {
    hasStallRef: false,
    stallCtxTime: 0,
    stallPerf: 0,
    lastKickPerf: 0,
  };
}

export function createFeelState(): HotFeelState {
  return {
    hitstopRemaining: 0,
    impactFrameRemaining: 0,
    impactFrameDuration: 0.032,
    impactFrameX: 0.5,
    impactFrameY: 0.5,
    screenShake: 0,
    bulletTimeRemaining: 0,
    stunRemaining: 0,
  };
}

export function createHotScratchBuffers(): HotScratchBuffers {
  const impactRayCos = new Float64Array(HOT_IMPACT_RAY_COUNT);
  const impactRaySin = new Float64Array(HOT_IMPACT_RAY_COUNT);
  for (let i = 0; i < HOT_IMPACT_RAY_COUNT; i++) {
    const angle = (Math.PI * 2 * i) / HOT_IMPACT_RAY_COUNT + (i % 2 === 0 ? 0.08 : -0.05);
    impactRayCos[i] = Math.cos(angle);
    impactRaySin[i] = Math.sin(angle);
  }
  return {
    audioCounts: new Int32Array(3),
    clearIndices: new Int32Array(HOT_MAX_ENEMIES),
    telegraphIndices: new Int32Array(HOT_MAX_ENEMIES),
    telegraphLeads: new Float64Array(HOT_MAX_ENEMIES),
    strikeIndices: new Int32Array(HOT_MAX_ENEMIES),
    combatCounts: new Int32Array(2),
    dotIndices: new Int32Array(HOT_MAX_ENEMIES),
    dotDamages: new Int32Array(HOT_MAX_ENEMIES),
    arcFromIndices: new Int32Array(HOT_MAX_ARCS),
    arcToIndices: new Int32Array(HOT_MAX_ARCS),
    deadX: new Float64Array(HOT_MAX_ENEMIES),
    deadY: new Float64Array(HOT_MAX_ENEMIES),
    deadBoss: new Uint8Array(HOT_MAX_ENEMIES),
    impactX: new Float64Array(HOT_MAX_IMPACTS),
    impactY: new Float64Array(HOT_MAX_IMPACTS),
    impactRayCos,
    impactRaySin,
  };
}
