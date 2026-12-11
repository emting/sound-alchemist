import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { lintHotSource } from '../../scripts/lint-hot.mjs';

const require = createRequire(import.meta.url);
const hot = require('../../assets/js/hot-loop.js');

test('lint-hot rejects heap allocations in *.hot.ts', () => {
  const badSamples = [
    ['new Object()', 'export function f() { return new Map(); }', 'hot/no-new'],
    ['object literal', 'export function f() { return { a: 1 }; }', 'hot/no-object-literal'],
    ['array literal', 'export function f() { return [1, 2]; }', 'hot/no-array-literal'],
    ['arrow closure', 'export function f(a: number[]) { const g = (x: number) => x + 1; return g(a[0]); }', 'hot/no-closure'],
    ['spread', 'export function f(a: number[]) { return Math.max(...a); }', 'hot/no-spread'],
    ['template alloc', 'export function f(x: number) { return `v=${x}`; }', 'hot/no-template-alloc'],
    ['filter method', 'export function f(a: number[]) { return a.filter(Boolean); }', 'hot/no-alloc-method'],
    ['slice method', 'export function f(a: number[]) { return a.slice(); }', 'hot/no-alloc-method'],
    ['Object.keys', 'export function f(o: object) { return Object.keys(o); }', 'hot/no-alloc-call'],
    ['string concat', 'export function f(x: number) { return "x=" + x; }', 'hot/no-string-concat'],
  ];

  for (const [label, src, expectedRule] of badSamples) {
    const violations = lintHotSource(src, 'bad.hot.ts');
    assert.ok(
      violations.some((v) => v.rule === expectedRule),
      `Expected ${label} to trigger ${expectedRule}, got ${JSON.stringify(violations)}`
    );
  }
});

test('evaluateEnemyParryWindowHot supports perfect parry and 85ms coyote parry', () => {
  const enemy = {
    id: 'e1',
    lane: 1,
    x: 0.4,
    speed: 0.05,
    hp: 30,
    maxHp: 30,
    weakness: 'metal',
    attackTimer: 0,
    attackMax: 4,
    telegraphing: true,
    cuePending: false,
    cueAt: 8.65,
    strikeAt: 10.0,
    stunTimer: 0,
    dotStacks: 0,
    dotTimer: 0,
  };

  assert.equal(hot.evaluateEnemyParryWindowHot(enemy, 9.5, 9.5, 0, hot.PARRY_COYOTE_SEC), 1, 'before strikeAt => perfect parry (1)');
  assert.equal(hot.evaluateEnemyParryWindowHot(enemy, 10.0, 10.0, 0, hot.PARRY_COYOTE_SEC), 1, 'at strikeAt => perfect parry (1)');
  assert.equal(hot.evaluateEnemyParryWindowHot(enemy, 10.06, 10.06, 0, hot.PARRY_COYOTE_SEC), 2, 'within 85ms after strikeAt => coyote parry (2)');
  assert.equal(hot.evaluateEnemyParryWindowHot(enemy, 10.12, 10.12, 0, hot.PARRY_COYOTE_SEC), 0, 'past 85ms coyote window => closed (0)');
});

test('stepFeelTimersHot tracks hitstop freeze and bullet-time HUD flag', () => {
  const feel = hot.createFeelState();
  feel.hitstopRemaining = 0.05;
  feel.impactFrameRemaining = 0.032;
  feel.bulletTimeRemaining = 1.0;

  const flags1 = hot.stepFeelTimersHot(feel, 0.016);
  assert.equal(flags1 & 2, 2, 'hitstop bit set while hitstopRemaining > 0');
  assert.equal(flags1 & 1, 1, 'bulletTime bit set');
  assert.ok(feel.impactFrameRemaining > 0 && feel.impactFrameRemaining < 0.032);

  hot.stepFeelTimersHot(feel, 0.1);
  const flags2 = hot.stepFeelTimersHot(feel, 0.016);
  assert.equal(flags2 & 2, 0, 'hitstop bit cleared after expiry');
});

test('findPrimaryTargetIndexHot, stepEnemiesCombatHot, and compactDeadEnemiesHot work at high enemy count', () => {
  const buf = hot.createHotScratchBuffers();
  const enemies = [];
  for (let i = 0; i < 120; i++) {
    enemies.push({
      id: `e${i}`,
      lane: i % 3,
      x: 0.25 + (i % 40) * 0.015,
      yOffset: 0,
      speed: 0.05,
      hp: i % 10 === 0 ? 0 : 20,
      maxHp: 20,
      isBoss: i === 0,
      weakness: 'metal',
      attackTimer: 3.0,
      attackMax: 4.0,
      telegraphing: false,
      strikeAt: null,
      stunTimer: 0,
      dotStacks: 0,
      dotTimer: 0,
      hitFlashTimer: 0.05,
    });
  }

  const targetIdx = hot.findPrimaryTargetIndexHot(enemies, 1);
  assert.equal(enemies[targetIdx].lane, 1);
  assert.equal(enemies[targetIdx].x, 0.25);

  const malletIdx = hot.stepEnemiesCombatHot(
    enemies,
    0.016,
    0.016,
    false,
    true,
    false,
    buf.dotIndices,
    buf.dotDamages,
    buf.arcFromIndices,
    buf.arcToIndices,
    buf.combatCounts
  );
  assert.equal(malletIdx, -1);

  const killed = hot.compactDeadEnemiesHot(enemies, buf.deadX, buf.deadY, buf.deadBoss);
  assert.equal(killed, 12);
  assert.equal(enemies.length, 108);
  assert.equal(buf.deadBoss[0], 1);
});

test('watchAudioStallHot mutates state without allocations and triggers kick after 400ms', () => {
  const hs = hot.createAudioClockHotState();
  assert.equal(hot.watchAudioStallHot(hs, true, 1.0, 1000), false);
  assert.equal(hot.watchAudioStallHot(hs, true, 1.0, 1200), false);
  assert.equal(hot.watchAudioStallHot(hs, true, 1.0, 1450), false, 'lastKickPerf=0, 1450 - 0 <= 2000');
  assert.equal(hot.watchAudioStallHot(hs, true, 1.0, 2500), true, 'stalled > 400ms and > 2000ms since last kick');
});
