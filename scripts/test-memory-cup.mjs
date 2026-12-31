import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COOLDOWN_MS,
  LIQUID_COLORS,
  MemoryCupController,
  PHASE_DURATIONS_SEC,
  SPILL_MAX_HOLD_SEC,
  TEMPTED_DURATION_SEC,
  TEMPTED_INTERVAL_SEC,
  TEMPTED_SUSTAIN_SEC,
  getBubbleRate,
  getLiquidColorHex,
  getMemoryPressureLevel,
  getWobbleIntensity,
} from '../src/memoryCupState.ts';
import {
  DEFAULT_MEMORY_CUP_2D_ANCHOR,
  getMemoryCup2dBounds,
  hitTestMemoryCup2d,
} from '../src/memoryCup2d.ts';

function makeSnapshot(usagePercent) {
  const totalBytes = 16 * 1024 * 1024 * 1024;
  const usedBytes = Math.round((usagePercent / 100) * totalBytes);
  return {
    totalBytes,
    usedBytes,
    availableBytes: totalBytes - usedBytes,
    usagePercent,
    platformSupported: true,
    canClean: true,
  };
}

test('pressure tiers, liquid colors, wobble, and bubble rates follow thresholds (<60, 60-80, >80)', () => {
  assert.equal(getMemoryPressureLevel(0), 'low');
  assert.equal(getMemoryPressureLevel(59.9), 'low');
  assert.equal(getLiquidColorHex(42), LIQUID_COLORS.low);
  assert.equal(getBubbleRate(59.9), 0);

  assert.equal(getMemoryPressureLevel(60), 'medium');
  assert.equal(getMemoryPressureLevel(75), 'medium');
  assert.equal(getMemoryPressureLevel(80), 'medium');
  assert.equal(getLiquidColorHex(70), LIQUID_COLORS.medium);
  assert.equal(getBubbleRate(80), 0);

  assert.equal(getMemoryPressureLevel(80.1), 'high');
  assert.equal(getMemoryPressureLevel(96), 'high');
  assert.equal(getLiquidColorHex(92), LIQUID_COLORS.high);
  assert.ok(getBubbleRate(85) > 0.35);
  assert.ok(getWobbleIntensity(90) > getWobbleIntensity(70));
  assert.ok(getWobbleIntensity(70) > getWobbleIntensity(30));
});

test('displayPercent initializes cleanly on first snapshot and eases smoothly afterward', () => {
  const ctrl = new MemoryCupController();
  ctrl.updateSnapshot(makeSnapshot(40));
  let st = ctrl.getVisualState(1000);
  assert.equal(st.displayPercent, 40);
  assert.equal(st.targetPercent, 40);

  ctrl.updateSnapshot(makeSnapshot(88));
  st = ctrl.step(0.1, 1100);
  assert.ok(st.displayPercent > 40 && st.displayPercent < 88, 'should interpolate smoothly toward target');
  const prev = st.displayPercent;

  for (let i = 0; i < 20; i++) {
    st = ctrl.step(0.1, 1200 + i * 100);
  }
  assert.ok(st.displayPercent > prev);
  assert.ok(Math.abs(st.displayPercent - 88) < 0.05);
});

test('5-step knockover state machine runs windup -> knock -> spill -> recover -> idle and refills to post-clean percent', async () => {
  const events = [];
  let resolveClean;
  const ctrl = new MemoryCupController({
    onKnock: () => events.push('knock'),
    onSpillStart: () => events.push('spill'),
    onRecoverStart: () => events.push('recover'),
    onCleanRequest: () =>
      new Promise((resolve) => {
        events.push('cleanRequest');
        resolveClean = resolve;
      }),
    onCleanComplete: (res) => events.push(`cleanComplete:${res?.afterPercent}`),
  });

  ctrl.updateSnapshot(makeSnapshot(86));
  const t0 = 10_000;
  assert.equal(ctrl.triggerKnock(t0), true);
  let st = ctrl.getVisualState(t0);
  assert.equal(st.phase, 'windup');
  assert.equal(st.isCleaning, true);

  // Step through windup (0.55s in <=0.5s chunks)
  st = ctrl.step(0.3, t0 + 300);
  assert.equal(st.phase, 'windup');
  st = ctrl.step(0.25, t0 + 550);
  assert.equal(st.phase, 'knock');
  assert.deepEqual(events, ['knock']);

  // Step through knock (0.42s) -> triggers spill & async onCleanRequest
  st = ctrl.step(PHASE_DURATIONS_SEC.knock, t0 + 970);
  assert.equal(st.phase, 'spill');
  assert.deepEqual(events, ['knock', 'spill', 'cleanRequest']);

  // Step half of spill while clean is still in flight
  st = ctrl.step(0.45, t0 + 1420);
  assert.equal(st.phase, 'spill');
  assert.ok(st.displayPercent < 86, 'liquid should drain during spill');

  // Resolve clean with lower post-clean memory percent
  resolveClean({
    beforeUsedBytes: 14_000_000_000,
    afterUsedBytes: 8_000_000_000,
    freedBytes: 6_000_000_000,
    beforePercent: 86,
    afterPercent: 52,
    trimmedProcesses: 18,
    limitedPermission: false,
    cooldownRemainingSecs: 0,
    supported: true,
  });
  await Promise.resolve();

  // Finish spill (>= 0.85s total)
  st = ctrl.step(0.45, t0 + 1870);
  assert.equal(st.phase, 'recover');
  assert.equal(st.targetPercent, 52);
  assert.ok(events.includes('recover'));
  assert.ok(events.includes('cleanComplete:52'));

  // Step through recover (1.05s in <=0.5s chunks) -> returns to idle and refills toward 52%
  st = ctrl.step(0.5, t0 + 2370);
  assert.equal(st.phase, 'recover');
  st = ctrl.step(0.5, t0 + 2870);
  assert.equal(st.phase, 'recover');
  st = ctrl.step(0.1, t0 + 2970);
  assert.equal(st.phase, 'idle');
  assert.equal(st.isCleaning, false);
  assert.equal(st.pressure, 'low');
  assert.equal(st.liquidColorHex, LIQUID_COLORS.low);
});

test('slow async cleanup holds spill gracefully up to SPILL_MAX_HOLD_SEC and never freezes', async () => {
  const ctrl = new MemoryCupController({
    onCleanRequest: () => new Promise(() => {}), // never resolves
  });
  ctrl.updateSnapshot(makeSnapshot(82));
  const t0 = 50_000;
  assert.equal(ctrl.triggerKnock(t0), true);
  ctrl.step(0.3, t0 + 300);
  ctrl.step(0.25, t0 + 550);
  ctrl.step(PHASE_DURATIONS_SEC.knock, t0 + 970);

  // At 1.0s into spill (>0.85s, <2.50s), still holding spill gracefully
  let st = ctrl.step(0.5, t0 + 1470);
  st = ctrl.step(0.5, t0 + 1970);
  assert.equal(st.phase, 'spill');

  // Step past SPILL_MAX_HOLD_SEC (2.50s) -> transitions to recover without freezing
  for (let i = 0; i < 4; i++) {
    st = ctrl.step(0.45, t0 + 2100 + i * 450);
  }
  assert.equal(st.phase, 'recover');
});

test('8s cooldown debounce blocks spam triggers and reports remaining seconds', () => {
  assert.equal(COOLDOWN_MS, 8_000);
  const ctrl = new MemoryCupController();
  ctrl.updateSnapshot(makeSnapshot(75));

  const t0 = 100_000;
  assert.equal(ctrl.canTriggerClean(t0), true);
  assert.equal(ctrl.getCooldownRemainingSecs(t0), 0);

  assert.equal(ctrl.triggerKnock(t0), true);
  assert.equal(ctrl.canTriggerClean(t0 + 100), false);
  assert.equal(ctrl.getCooldownRemainingSecs(t0 + 1000), 7);

  // Complete full animation (2.87s) while still inside 8s cooldown
  ctrl.step(0.3, t0 + 300);
  ctrl.step(0.25, t0 + 550);
  ctrl.step(PHASE_DURATIONS_SEC.knock, t0 + 970);
  ctrl.step(0.45, t0 + 1420);
  ctrl.step(0.45, t0 + 1870);
  ctrl.step(0.5, t0 + 2370);
  ctrl.step(0.5, t0 + 2870);
  ctrl.step(0.1, t0 + 2970);
  assert.equal(ctrl.getVisualState(t0 + 2970).phase, 'idle');

  // Still blocked before 8s elapses
  assert.equal(ctrl.canTriggerClean(t0 + COOLDOWN_MS - 1000), false);
  assert.equal(ctrl.triggerKnock(t0 + COOLDOWN_MS - 1000), false);
  assert.equal(ctrl.getCooldownRemainingSecs(t0 + COOLDOWN_MS - 1000), 1);

  // Allowed once 8s cooldown expires
  assert.equal(ctrl.canTriggerClean(t0 + COOLDOWN_MS), true);
  assert.equal(ctrl.getCooldownRemainingSecs(t0 + COOLDOWN_MS), 0);
  assert.equal(ctrl.triggerKnock(t0 + COOLDOWN_MS), true);
});

test('high-usage cat easter egg (>85% for >=4s) activates temptedActive periodically when idle and off cooldown', () => {
  const ctrl = new MemoryCupController();
  ctrl.updateSnapshot(makeSnapshot(88));
  let now = 200_000;

  // Below 4s sustain -> not tempted yet
  for (let i = 0; i < 7; i++) {
    now += 500;
    const st = ctrl.step(0.5, now);
    assert.equal(st.temptedActive, false);
  }

  // Cross 4.0s sustain -> temptedActive turns ON
  now += 500;
  let st = ctrl.step(0.5, now);
  assert.equal(st.temptedActive, true);

  // Still ON within 3.5s window
  now += 2000;
  st = ctrl.step(0.5, now);
  st = ctrl.step(0.5, now + 500);
  assert.equal(st.temptedActive, true);

  // Advance past TEMPTED_DURATION_SEC (3.5s) -> turns OFF until next 12s cycle
  for (let i = 0; i < 6; i++) {
    now += 500;
    st = ctrl.step(0.5, now);
  }
  assert.equal(st.temptedActive, false);

  // Advance to start of next TEMPTED_INTERVAL_SEC (12s) cycle -> turns ON again
  const stepsToNextCycle = Math.ceil((TEMPTED_INTERVAL_SEC - TEMPTED_DURATION_SEC) / 0.5);
  let sawTemptedAgain = false;
  for (let i = 0; i < stepsToNextCycle + 4; i++) {
    now += 500;
    st = ctrl.step(0.5, now);
    if (st.temptedActive) sawTemptedAgain = true;
  }
  assert.equal(sawTemptedAgain, true);

  // Dropping usage <= 85% immediately clears temptedActive
  ctrl.updateSnapshot(makeSnapshot(80));
  st = ctrl.step(0.5, now + 500);
  assert.equal(st.temptedActive, false);
  assert.ok(TEMPTED_SUSTAIN_SEC === 4.0);
});

test('2D bounds and hit-testing sit cleanly in front of 2D mouse inside 420x440 bounds', () => {
  const b = getMemoryCup2dBounds();
  assert.equal(b.baseX, DEFAULT_MEMORY_CUP_2D_ANCHOR.baseX);
  assert.equal(b.baseY, DEFAULT_MEMORY_CUP_2D_ANCHOR.baseY);
  assert.ok(b.left > 20, 'should stay inside left viewport edge');
  assert.ok(b.right < 81, 'should stay clear of 2D keyboard left edge (x=81)');
  assert.ok(b.top >= 350, 'should sit cleanly below 2D mouse bottom (y~350) without covering mouse');
  assert.ok(b.bottom < 440, 'should stay inside 440 logical height');

  assert.equal(hitTestMemoryCup2d(b.centerX, b.centerY), true);
  assert.equal(hitTestMemoryCup2d(310, 270), false, 'should not overlap right-side tail zone');
  assert.equal(hitTestMemoryCup2d(NaN, 260), false);
});
