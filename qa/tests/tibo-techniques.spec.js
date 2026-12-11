const { test, expect } = require('@playwright/test');
const { openGame, pageErrors, gameUrl } = require('../lib/harness');

test('tibo.dog techniques: coyote time, hitstop, impact frame, .hot.ts loop, and statechart fixes', async ({ page }) => {
  await openGame(page);

  // 1. Verify .hot.ts bundle loaded and zero page errors
  const hotLoaded = await page.evaluate(() => {
    const h = window.SoundAlchemistHot;
    return !!(
      h &&
      typeof h.stepEnemiesAudioClockHot === 'function' &&
      typeof h.stepEnemiesCombatHot === 'function' &&
      typeof h.evaluateEnemyParryWindowHot === 'function' &&
      typeof h.stepFeelTimersHot === 'function'
    );
  });
  expect(hotLoaded).toBe(true);

  // 2. Parry Coyote Time (85ms past strikeAt) + Hitstop + Impact Frame
  const parryResult = await page.evaluate(() => {
    const e = state.enemies[0];
    const now = audioClock.heard();
    e.weakness = 'metal';
    e.hp = 80;
    e.telegraphing = true;
    e.cuePending = false;
    e.cueAt = now - 1.3;
    // Set strikeAt 45ms in the past — inside the 85ms parry coyote window
    e.strikeAt = now - 0.045;
    e.attackTimer = 0;
    const beforeHp = e.hp;
    const beforeHitstop = state.hitstopCount;
    const beforeImpact = state.impactFrameCount;

    handleParryInput('metal');

    return {
      coyoteParries: state.coyoteParries,
      damaged: e.hp < beforeHp,
      hitstopTriggered: state.hitstopCount > beforeHitstop && state.hitstopRemaining > 0,
      impactTriggered: state.impactFrameCount > beforeImpact && state.impactFrameRemaining > 0,
      telegraphCleared: !e.telegraphing && e.strikeAt === null,
    };
  });
  expect(parryResult).toEqual({
    coyoteParries: 1,
    damaged: true,
    hitstopTriggered: true,
    impactTriggered: true,
    telegraphCleared: true,
  });

  // 3. Hitstop freezes enemy movement while audioClock stays alive
  const hitstopFreeze = await page.evaluate(() => {
    const e = state.enemies[0];
    e.stunTimer = 0;
    e.x = 0.65;
    state.hitstopRemaining = 0.06;
    const xBefore = e.x;
    updateGame(0.016);
    const xDuringHitstop = e.x;
    updateGame(0.1); // expire hitstop
    updateGame(0.016); // next frame moves normally
    const xAfterHitstop = e.x;
    return { xBefore, xDuringHitstop, xAfterHitstop };
  });
  expect(hitstopFreeze.xDuringHitstop).toBe(hitstopFreeze.xBefore);
  expect(hitstopFreeze.xAfterHitstop).toBeLessThan(hitstopFreeze.xBefore);

  // 3b. Two-phase Impact Frame guarantees Phase 1 (monochrome rays) & Phase 2 (tinted afterimage) even on 33ms frame spikes
  const impactPhases = await page.evaluate(() => {
    triggerImpactFeel(0.045, 0.032, '#fde047', 0.5, 0.5);
    const stageInit = state.impactFrameStage;
    // Simulate a 33ms frame spike where updateGame decrements impactFrameRemaining to 0 before drawGame runs
    updateGame(0.033);
    const stageBeforeDraw1 = state.impactFrameStage;
    drawGame(0.033);
    const stageAfterDraw1 = state.impactFrameStage;
    updateGame(0.033);
    drawGame(0.033);
    const stageAfterDraw2 = state.impactFrameStage;
    return { stageInit, stageBeforeDraw1, stageAfterDraw1, stageAfterDraw2 };
  });
  expect(impactPhases).toEqual({
    stageInit: 1,
    stageBeforeDraw1: 1,
    stageAfterDraw1: 2,
    stageAfterDraw2: 0,
  });

  // 4. Overload Coyote Time (65ms past overloadAt salvages as normal release without stun)
  const overloadCoyote = await page.evaluate(() => {
    state.mana = 5;
    state.stunRemaining = 0;
    const idx = state.hand.findIndex((c) => getEffectiveCardCharge(c) > 0.01);
    if (idx < 0) return { skipped: true };
    initiateCardCast(idx);
    const cast = state.activeCast;
    // Simulate release at overloadAt + 30ms (inside 65ms coyote window)
    const now = audioClock.heard();
    const targetElapsed = (cast.overloadAt - cast.startAt) + 0.03;
    cast.startAt = now - targetElapsed;
    cast.overloadAt = cast.startAt + cast.duration + cast.windowSec * 0.85;
    cast.pressed = audioClock.inputStamp() - targetElapsed * 1000;
    const peaksBefore = state.peakHits;
    releaseActiveCast();
    return {
      coyoteReleases: state.coyoteReleases,
      stunRemaining: state.stunRemaining,
      activeCastCleared: state.activeCast === null,
      notRuledPeak: state.peakHits === peaksBefore,
    };
  });
  expect(overloadCoyote).toEqual({
    coyoteReleases: 1,
    stunRemaining: 0,
    activeCastCleared: true,
    notRuledPeak: true,
  });

  // 5. Statechart fixes:
  // (a) [R] / btnEndTurn blocked during activeCast
  const endTurnBlocked = await page.evaluate(() => {
    state.mana = 5;
    const idx = state.hand.findIndex((c) => getEffectiveCardCharge(c) > 0.01);
    if (idx < 0) return { skipped: true };
    initiateCardCast(idx);
    const handBefore = state.hand.map((c) => c.id);
    document.getElementById('btnEndTurn').click();
    const handAfter = state.hand.map((c) => c.id);
    const stillCasting = state.activeCast !== null;
    cancelActiveCast();
    return {
      sameHand: JSON.stringify(handBefore) === JSON.stringify(handAfter),
      stillCasting,
      btnDisabledAfterCancel: document.getElementById('btnReleaseCast').disabled,
    };
  });
  expect(endTurnBlocked).toEqual({
    sameHand: true,
    stillCasting: true,
    btnDisabledAfterCancel: true,
  });

  // (b) Stun immediately clears enemy cuePending & strikeAt
  const stunClearsCue = await page.evaluate(() => {
    const e = state.enemies[0];
    state.selectedLane = e.lane;
    e.hp = 100;
    e.cuePending = true;
    e.telegraphing = true;
    e.strikeAt = audioClock.heard() + 0.5;
    const stunCard = ALL_CARDS.find((c) => c.id === 'A05');
    executeCardEffect(stunCard, true);
    return {
      cuePending: !!e.cuePending,
      telegraphing: !!e.telegraphing,
      strikeAt: e.strikeAt,
    };
  });
  expect(stunClearsCue).toEqual({
    cuePending: false,
    telegraphing: false,
    strikeAt: null,
  });

  // (c) Reward modal blocks cast / parry / end turn
  const rewardGuard = await page.evaluate(() => {
    state.rewardPending = true;
    state.mana = 5;
    const castsBefore = state.totalCasts;
    initiateCardCast(0);
    const activeCast = state.activeCast;
    state.rewardPending = false;
    return { blocked: state.totalCasts === castsBefore && activeCast === null };
  });
  expect(rewardGuard.blocked).toBe(true);

  // 6. High-enemy-count (120 enemies) .hot.ts stress test
  const stress120 = await page.evaluate(() => {
    const template = state.enemies[0];
    while (state.enemies.length < 120) {
      state.enemies.push({
        ...template,
        id: `stress_${state.enemies.length}`,
        lane: state.enemies.length % 3,
        x: 0.4 + (state.enemies.length % 40) * 0.012,
        hp: 50,
        maxHp: 50,
        attackTimer: 5.0,
        telegraphing: false,
        cuePending: false,
        strikeAt: null,
        stunTimer: 0,
        dotStacks: 0,
        dotTimer: 0,
      });
    }
    const t0 = performance.now();
    for (let f = 0; f < 30; f++) {
      updateGame(0.016);
      drawGame(0.016);
    }
    const elapsedMs = performance.now() - t0;
    return { count: state.enemies.length, avgFrameMs: elapsedMs / 30 };
  });
  expect(stress120.count).toBe(120);
  expect(stress120.avgFrameMs).toBeLessThan(100);

  expect(pageErrors(page)).toEqual([]);
});

test('statechart fix: delayed pointer clicks on End Turn and Skip Tutorial do not trigger global pointerup release', async ({ page }) => {
  await page.goto(await gameUrl());
  await page.waitForFunction(() => typeof state === 'object' && state.awaitingStart);
  await page.locator('#btnStartGame').click();
  await page.waitForFunction(() => state.tutorialStep === 1);
  await page.locator('#btnLane2').click();
  await page.waitForFunction(() => state.tutorialStep === 2);

  // Tap first charged card, wait 210ms (> 140ms hold threshold), then click Skip Tutorial
  const tutCardIdx = await page.evaluate(() => state.hand.findIndex((c) => getEffectiveCardCharge(c) > 0.01));
  await page.locator('#handContainer > div').nth(tutCardIdx).click();
  await page.waitForTimeout(210);
  expect(await page.locator('#btnReleaseCast').isDisabled()).toBe(false);

  const castsBeforeSkip = await page.evaluate(() => state.totalCasts);
  await page.locator('#btnSkipTutorial').click();
  await page.waitForFunction(() => state.tutorialStep === 0 && state.enemies.length > 0);
  expect(await page.evaluate(() => ({ active: state.activeCast, casts: state.totalCasts }))).toEqual({
    active: null,
    casts: castsBeforeSkip,
  });
  expect(await page.locator('#btnReleaseCast').isDisabled()).toBe(true);

  // Now in live combat: tap a charged card, wait 210ms, click visible End Turn button
  const combatCardIdx = await page.evaluate(() => {
    state.mana = 5;
    renderHandUI();
    return state.hand.findIndex((c) => getEffectiveCardCharge(c) > 0.01);
  });
  await page.locator('#handContainer > div').nth(combatCardIdx).click();
  await page.waitForTimeout(210);
  const beforeEndTurn = await page.evaluate(() => ({
    hand: state.hand.map((c) => c.id),
    mana: state.mana,
    castCardId: state.activeCast ? state.activeCast.card.id : null,
    totalCasts: state.totalCasts,
  }));
  await page.locator('#btnEndTurn').click();
  const afterEndTurn = await page.evaluate(() => ({
    hand: state.hand.map((c) => c.id),
    mana: state.mana,
    castCardId: state.activeCast ? state.activeCast.card.id : null,
    totalCasts: state.totalCasts,
  }));
  expect(afterEndTurn).toEqual(beforeEndTurn);
});
