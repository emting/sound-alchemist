import type {
  HotEnemy,
  HotFeelState,
  HotFloatingText,
  HotLightningArc,
  HotParticle,
  HotProjectile,
  HotSoundBeam,
} from './types';

export function getLaneYRatioHot(lane: number): number {
  return lane === 0 ? 0.25 : lane === 1 ? 0.52 : 0.79;
}

/**
 * Zero-allocation timer stepper for hitstop, impact frame, screen shake,
 * bullet time, and overload stun.
 * Returns bitmask:
 *   bit 0 (1): bulletTimeRemaining changed (HUD needs refresh)
 *   bit 1 (2): hitstop is currently active (freeze spatial motion this frame)
 */
export function stepFeelTimersHot(feel: HotFeelState, dt: number): number {
  let flags = 0;

  if (feel.screenShake > 0) {
    feel.screenShake = feel.screenShake > dt ? feel.screenShake - dt : 0;
  }
  if (feel.impactFrameRemaining > 0) {
    feel.impactFrameRemaining = feel.impactFrameRemaining > dt ? feel.impactFrameRemaining - dt : 0;
  }
  if (feel.hitstopRemaining > 0) {
    feel.hitstopRemaining = feel.hitstopRemaining > dt ? feel.hitstopRemaining - dt : 0;
    flags |= 2;
  }
  if (feel.bulletTimeRemaining > 0) {
    feel.bulletTimeRemaining = feel.bulletTimeRemaining > dt ? feel.bulletTimeRemaining - dt : 0;
    flags |= 1;
  }
  if (feel.stunRemaining > 0) {
    feel.stunRemaining = feel.stunRemaining > dt ? feel.stunRemaining - dt : 0;
  }

  return flags;
}

/**
 * Zero-allocation single-pass primary target finder.
 * Replaces `state.enemies.filter(...).sort(...)` and `[...state.enemies].sort(...)`.
 * Returns index into `enemies`, or -1 if empty.
 */
export function findPrimaryTargetIndexHot(enemies: HotEnemy[], selectedLane: number): number {
  const len = enemies.length;
  if (len === 0) return -1;

  let laneBestIdx = -1;
  let laneBestX = Infinity;
  let anyBestIdx = 0;
  let anyBestX = enemies[0].x;

  for (let i = 0; i < len; i++) {
    const e = enemies[i];
    const ex = e.x;
    if (ex < anyBestX) {
      anyBestX = ex;
      anyBestIdx = i;
    }
    if (e.lane === selectedLane && ex < laneBestX) {
      laneBestX = ex;
      laneBestIdx = i;
    }
  }

  return laneBestIdx !== -1 ? laneBestIdx : anyBestIdx;
}

/**
 * Zero-allocation per-frame enemy movement, DoT tick, R08 chain-lightning collision,
 * and R09 front-line mallet collision (`e.x <= 0.20`).
 *
 * Returns the index of the enemy that triggered R09 mallet collision, or -1 if none.
 * Writes DoT hit events and R08 chain-lightning pairs into caller-owned typed arrays:
 *   outCounts[0] = dotCount
 *   outCounts[1] = arcCount
 */
export function stepEnemiesCombatHot(
  enemies: HotEnemy[],
  dt: number,
  enemyDt: number,
  hasR08: boolean,
  hasR09: boolean,
  malletUsedThisWave: boolean,
  outDotIndices: Int32Array,
  outDotDamages: Int32Array,
  outArcFromIndices: Int32Array,
  outArcToIndices: Int32Array,
  outCounts: Int32Array
): number {
  const len = enemies.length;
  const maxDot = outDotIndices.length;
  const maxArc = outArcFromIndices.length;
  let dotCount = 0;
  let arcCount = 0;
  let malletTriggerIdx = -1;
  let malletActive = hasR09 && !malletUsedThisWave;

  for (let i = 0; i < len; i++) {
    const e = enemies[i];

    if (e.hitFlashTimer != null && e.hitFlashTimer > 0) {
      e.hitFlashTimer = e.hitFlashTimer > dt ? e.hitFlashTimer - dt : 0;
    }

    if (e.dotStacks > 0) {
      e.dotTimer += dt;
      if (e.dotTimer >= 1.0) {
        e.dotTimer = 0;
        const dmg = e.dotStacks + (hasR08 ? 4 : 0);
        e.hp -= dmg;
        if (dotCount < maxDot) {
          outDotIndices[dotCount] = i;
          outDotDamages[dotCount] = dmg;
          dotCount += 1;
        }
        if (hasR08) {
          for (let j = 0; j < len; j++) {
            if (j === i) continue;
            const other = enemies[j];
            other.hp -= 3;
            if (arcCount < maxArc) {
              outArcFromIndices[arcCount] = i;
              outArcToIndices[arcCount] = j;
              arcCount += 1;
            }
          }
        }
      }
    }

    if (e.stunTimer > 0) {
      e.stunTimer = e.stunTimer > dt ? e.stunTimer - dt : 0;
      continue;
    }

    if (e.x > 0.20) {
      e.x -= e.speed * enemyDt;
    } else if (malletActive) {
      malletActive = false;
      malletTriggerIdx = i;
      e.x = 0.46;
      e.stunTimer = 2.0;
      e.hp -= 12;
      e.hitFlashTimer = 0.11;
    }
  }

  outCounts[0] = dotCount;
  outCounts[1] = arcCount;
  return malletTriggerIdx;
}

/**
 * Zero-allocation in-place dead enemy compaction.
 * Replaces `state.enemies = state.enemies.filter(...)` every frame.
 * Returns number of enemies killed and writes their positions/boss flags into output buffers.
 */
export function compactDeadEnemiesHot(
  enemies: HotEnemy[],
  outDeadX: Float64Array,
  outDeadY: Float64Array,
  outDeadBoss: Uint8Array
): number {
  const len = enemies.length;
  const maxDead = outDeadX.length;
  let writeIdx = 0;
  let killed = 0;

  for (let i = 0; i < len; i++) {
    const e = enemies[i];
    if (e.hp <= 0) {
      if (killed < maxDead) {
        outDeadX[killed] = e.x;
        outDeadY[killed] = getLaneYRatioHot(e.lane) + (e.yOffset || 0);
        outDeadBoss[killed] = e.isBoss ? 1 : 0;
      }
      killed += 1;
    } else {
      if (writeIdx !== i) {
        enemies[writeIdx] = e;
      }
      writeIdx += 1;
    }
  }

  if (killed > 0) {
    enemies.length = writeIdx;
  }
  return killed;
}

/**
 * Zero-allocation in-place particle stepping using swap-remove compaction.
 */
export function stepParticlesHot(
  particles: HotParticle[],
  dt: number,
  w: number,
  h: number
): number {
  let len = particles.length;
  const invW = w > 0 ? dt / w : 0;
  const invH = h > 0 ? dt / h : 0;
  const decay = dt * 1.8;

  let i = 0;
  while (i < len) {
    const p = particles[i];
    p.x += p.vx * invW;
    p.y += p.vy * invH;
    p.alpha -= decay;
    if (p.alpha <= 0) {
      len -= 1;
      if (i < len) {
        particles[i] = particles[len];
      }
    } else {
      i += 1;
    }
  }
  if (len !== particles.length) {
    particles.length = len;
  }
  return len;
}

/**
 * Zero-allocation in-place sound beam stepping.
 */
export function stepSoundBeamsHot(beams: HotSoundBeam[], dt: number): number {
  let len = beams.length;
  const decay = dt * 3.2;

  let i = 0;
  while (i < len) {
    const bm = beams[i];
    bm.alpha -= decay;
    if (bm.alpha <= 0) {
      len -= 1;
      if (i < len) {
        beams[i] = beams[len];
      }
    } else {
      i += 1;
    }
  }
  if (len !== beams.length) {
    beams.length = len;
  }
  return len;
}

/**
 * Zero-allocation in-place lightning arc stepping.
 */
export function stepLightningArcsHot(arcs: HotLightningArc[], dt: number): number {
  let len = arcs.length;
  const decay = dt * 2.8;

  let i = 0;
  while (i < len) {
    const arc = arcs[i];
    arc.alpha -= decay;
    if (arc.alpha <= 0) {
      len -= 1;
      if (i < len) {
        arcs[i] = arcs[len];
      }
    } else {
      i += 1;
    }
  }
  if (len !== arcs.length) {
    arcs.length = len;
  }
  return len;
}

/**
 * Zero-allocation in-place projectile stepping.
 * Writes completed projectile impact coordinates into `outImpactX`/`outImpactY`
 * and returns the number of impacts this frame.
 */
export function stepProjectilesHot(
  projectiles: HotProjectile[],
  dt: number,
  outImpactX: Float64Array,
  outImpactY: Float64Array
): number {
  let len = projectiles.length;
  const maxImpacts = outImpactX.length;
  const step = dt * 2.8;
  let impactCount = 0;

  let i = 0;
  while (i < len) {
    const pr = projectiles[i];
    pr.progress += step;
    if (pr.progress >= 1.0) {
      if (impactCount < maxImpacts) {
        outImpactX[impactCount] = pr.tx;
        outImpactY[impactCount] = pr.ty;
        impactCount += 1;
      }
      len -= 1;
      if (i < len) {
        projectiles[i] = projectiles[len];
      }
    } else {
      i += 1;
    }
  }
  if (len !== projectiles.length) {
    projectiles.length = len;
  }
  return impactCount;
}

/**
 * Zero-allocation in-place floating text stepping.
 */
export function stepFloatingTextsHot(
  texts: HotFloatingText[],
  dt: number,
  h: number
): number {
  let len = texts.length;
  const invH = h > 0 ? dt / h : 0;
  const decay = dt * 0.85;

  let i = 0;
  while (i < len) {
    const ft = texts[i];
    ft.y += ft.vy * invH;
    ft.alpha -= decay;
    if (ft.alpha <= 0) {
      len -= 1;
      if (i < len) {
        texts[i] = texts[len];
      }
    } else {
      i += 1;
    }
  }
  if (len !== texts.length) {
    texts.length = len;
  }
  return len;
}
