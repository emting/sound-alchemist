export interface HotEnemy {
  id: string;
  lane: number;
  x: number;
  yOffset?: number;
  speed: number;
  hp: number;
  maxHp: number;
  isBoss?: boolean;
  weakness: string;
  attackTimer: number;
  attackMax: number;
  telegraphing: boolean;
  cuePending?: boolean;
  cueAt?: number;
  cueNodes?: unknown;
  strikeAt: number | null;
  strikeSeenPerf?: number;
  stunTimer: number;
  dotStacks: number;
  dotTimer: number;
  hitFlashTimer?: number;
}

export interface HotParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  alpha: number;
}

export interface HotSoundBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  alpha: number;
  isPeak: boolean;
}

export interface HotLightningArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

export interface HotProjectile {
  x: number;
  y: number;
  tx: number;
  ty: number;
  progress: number;
  color: string;
}

export interface HotFloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  alpha: number;
}

export interface HotAudioClockState {
  hasStallRef: boolean;
  stallCtxTime: number;
  stallPerf: number;
  lastKickPerf: number;
}

export interface HotFeelState {
  hitstopRemaining: number;
  impactFrameRemaining: number;
  impactFrameDuration: number;
  impactFrameX: number;
  impactFrameY: number;
  screenShake: number;
  bulletTimeRemaining: number;
  stunRemaining: number;
}

export interface HotScratchBuffers {
  // Audio-clock enemy step outputs
  // counts[0] = clearCount, counts[1] = telegraphCount, counts[2] = strikeCount
  audioCounts: Int32Array;
  clearIndices: Int32Array;
  telegraphIndices: Int32Array;
  telegraphLeads: Float64Array;
  strikeIndices: Int32Array;

  // Combat step outputs
  // combatCounts[0] = dotCount, combatCounts[1] = arcCount
  combatCounts: Int32Array;
  dotIndices: Int32Array;
  dotDamages: Int32Array;
  arcFromIndices: Int32Array;
  arcToIndices: Int32Array;

  // Dead enemy compaction outputs
  deadX: Float64Array;
  deadY: Float64Array;
  deadBoss: Uint8Array;

  // Projectile impact outputs
  impactX: Float64Array;
  impactY: Float64Array;

  // Pre-computed unit vectors for 16 anime impact-frame speedlines
  impactRayCos: Float64Array;
  impactRaySin: Float64Array;
}
