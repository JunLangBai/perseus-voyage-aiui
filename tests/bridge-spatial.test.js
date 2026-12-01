import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGE_CONFIG,
  BRIDGE_HUB_SCREEN,
  BRIDGE_ZONES,
  bridgeTrackOffsetPx,
  bridgeZoneIndex,
  degToRad,
  getBridgeZoneMeta,
  isBridgeArea,
  isBridgeHub,
  isBridgeZone,
  normalizeBridgeZone,
  stepBridgeZone,
} from '../interaction/bridge-spatial.js';
import {
  BridgeConsoleController,
  CONSOLE_CONFIG,
  CONSOLE_SLOTS,
  drawBridgeConsole,
  hitTestConsoleCards,
  projectConsoleCards,
} from '../interaction/bridge-console.js';

function createFakeConsoleCtx() {
  const calls = [];
  return {
    calls,
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    clearRect(...args) { calls.push(['clearRect', ...args]); },
    fillRect(...args) { calls.push(['fillRect', ...args]); },
    beginPath() { calls.push(['beginPath']); },
    closePath() { calls.push(['closePath']); },
    moveTo(...args) { calls.push(['moveTo', ...args]); },
    lineTo(...args) { calls.push(['lineTo', ...args]); },
    arc(...args) { calls.push(['arc', ...args]); },
    setLineDash(...args) { calls.push(['setLineDash', ...args]); },
    stroke() { calls.push(['stroke']); },
    fill() { calls.push(['fill']); },
    fillText(...args) { calls.push(['fillText', ...args]); },
    flush() { calls.push(['flush']); },
  };
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y
  );
}

test('bridge zones expose hub state, 3-pane indices, metadata, and stepping cleanly', () => {
  assert.equal(BRIDGE_HUB_SCREEN, 'bridge-hub');
  assert.equal(isBridgeHub('bridge-hub'), true);
  assert.equal(isBridgeHub('bridge-left'), false);
  assert.equal(isBridgeArea('bridge-hub'), true);
  assert.equal(isBridgeArea('bridge-center'), true);
  assert.equal(isBridgeArea('starfield'), false);

  assert.deepEqual(BRIDGE_ZONES, ['bridge-left', 'bridge-center', 'bridge-right']);
  assert.equal(bridgeZoneIndex('bridge-left'), 0);
  assert.equal(bridgeZoneIndex('bridge-center'), 1);
  assert.equal(bridgeZoneIndex('bridge-right'), 2);

  assert.equal(bridgeTrackOffsetPx('bridge-left', 456), 0);
  assert.equal(bridgeTrackOffsetPx('bridge-center', 456), -456);
  assert.equal(bridgeTrackOffsetPx('bridge-right', 456), -912);
  assert.ok(BRIDGE_CONFIG.transitionMs > 0);
  assert.ok(BRIDGE_CONFIG.expandMs > 0);
  assert.ok(BRIDGE_CONFIG.collapseMs > 0);

  assert.equal(isBridgeZone('bridge-left'), true);
  assert.equal(isBridgeZone('starfield'), false);
  assert.equal(normalizeBridgeZone('overview'), 'bridge-left');
  assert.equal(normalizeBridgeZone('fleet'), 'bridge-right');
  assert.equal(normalizeBridgeZone('unknown', 'bridge-center'), 'bridge-center');

  assert.equal(getBridgeZoneMeta('bridge-left').shortLabel, '左舷总览');
  assert.equal(getBridgeZoneMeta('bridge-center').shortLabel, '中枢星盘');
  assert.equal(getBridgeZoneMeta('bridge-right').shortLabel, '右舷舰队');

  assert.equal(stepBridgeZone('bridge-left', 1), 'bridge-center');
  assert.equal(stepBridgeZone('bridge-center', 1), 'bridge-right');
  assert.equal(stepBridgeZone('bridge-right', 1), 'bridge-right');
  assert.equal(stepBridgeZone('bridge-right', 1, { wrap: true }), 'bridge-left');
  assert.equal(stepBridgeZone('bridge-left', -1, { wrap: true }), 'bridge-right');
});

test('orbital holodeck projects non-overlapping V-wing + overhead canopy 3D geometry with volumetric depth and accurate aiming', () => {
  assert.equal(CONSOLE_SLOTS.length, 5);
  for (const [w, h] of [[456, 316], [336, 444]]) {
    const { metrics, cards } = projectConsoleCards(0, 0, w, h, '');
    assert.equal(cards.length, 5);

    const byId = Object.fromEntries(cards.map((c) => [c.slot.id, c]));
    const left = byId['bridge-hub-left'];
    const center = byId['bridge-hub-center'];
    const right = byId['bridge-hub-right'];
    const menu = byId['bridge-hub-menu'];
    const secondary = byId['bridge-hub-secondary'];
    assert.ok(left && center && right && menu && secondary);

    // All 5 stations must remain cleanly in-bounds and mutually non-overlapping at neutral pose
    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      assert.ok(card.bounds.x >= 4, `${card.slot.id} left bound inside viewport (${w}x${h})`);
      assert.ok(card.bounds.x + card.bounds.width <= w - 4, `${card.slot.id} right bound inside viewport (${w}x${h})`);
      assert.ok(card.bounds.y >= 24, `${card.slot.id} top bound clears heading tape (${w}x${h})`);
      assert.ok(card.bounds.y + card.bounds.height <= h - 22, `${card.slot.id} bottom bound clears telemetry plinth (${w}x${h})`);
      // Chamfered sci-fi silhouettes + dual-plane volumetric depth backplanes
      assert.ok(card.poly.length >= 6, `${card.slot.id} uses chamfered polygonal silhouette`);
      assert.ok(card.backPoly && card.backPoly.length === card.poly.length, `${card.slot.id} projects volumetric backplane`);
      for (let j = i + 1; j < cards.length; j += 1) {
        assert.equal(
          rectsOverlap(card.bounds, cards[j].bounds),
          false,
          `${card.slot.id} and ${cards[j].slot.id} must not overlap at neutral pose (${w}x${h})`,
        );
      }
    }

    // V-Wing Orbital Deck spatial hierarchy (strictly distinct from flat top-row + lower-dock grid):
    // 1. Horizontal order left < center < right
    assert.ok(left.bounds.x + left.bounds.width < center.bounds.x, 'port wing sits cleanly left of center astrolabe');
    assert.ok(center.bounds.x + center.bounds.width < right.bounds.x, 'starboard wing sits cleanly right of center astrolabe');
    // 2. Central astrolabe sits elevated above the swept lower-flank wing consoles
    assert.ok(center.center.y < left.center.y - 24, 'center astrolabe must sit elevated above swept wing consoles');
    assert.ok(center.center.y < right.center.y - 24, 'center astrolabe must sit elevated above starboard wing console');
    // 3. Overhead canopy utility pods sit ABOVE the wing consoles (not in a lower utility row!)
    assert.ok(menu.bounds.y + menu.bounds.height < left.bounds.y - 16, 'menu canopy pod sits overhead above port wing');
    assert.ok(secondary.bounds.y + secondary.bounds.height < right.bounds.y - 16, 'secondary canopy pod sits overhead above starboard wing');
    // 4. Swept wings sit closer in 3D depth than the recessed central astrolabe
    assert.ok(left.avgDepth < center.avgDepth - 0.25, 'cantilevered port wing projects closer in 3D depth than core');
    assert.ok(right.avgDepth < center.avgDepth - 0.25, 'cantilevered starboard wing projects closer in 3D depth than core');

    // Dual-axis perspective foreshortening: outer edges are taller AND bottom edges are wider (upward desk slope)
    const leftOuterH = left.corners[3].y - left.corners[0].y;
    const leftInnerH = left.corners[2].y - left.corners[1].y;
    const leftTopW = left.corners[1].x - left.corners[0].x;
    const leftBotW = left.corners[2].x - left.corners[3].x;
    assert.ok(leftOuterH > leftInnerH + 4, 'port wing outer edge must show concave 3D yaw perspective');
    assert.ok(leftBotW > leftTopW + 2, 'port wing bottom edge must show upward desk pitch foreshortening');

    // Looking straight ahead locks onto central octagonal astrolabe (中枢星盘)
    const hitForward = hitTestConsoleCards(cards, metrics.cx, metrics.cy);
    assert.equal(hitForward?.slot.id, 'bridge-hub-center');
  }

  // Exact head gaze angles cleanly lock onto every one of the 5 stations
  for (const slot of CONSOLE_SLOTS) {
    const view = projectConsoleCards(slot.aimYaw, slot.aimPitch, 456, 316, '');
    const hit = hitTestConsoleCards(view.cards, view.metrics.cx, view.metrics.cy);
    assert.equal(hit?.slot.id, slot.id, `aiming at (${slot.aimYaw.toFixed(2)}, ${slot.aimPitch.toFixed(2)}) must hit ${slot.id}`);
  }
});

test('BridgeConsoleController enforces anti-bounce guard, dwells to play 3D unfold, and supports collapse & temple orbiting', () => {
  let clock = 1000;
  const ctx = createFakeConsoleCtx();
  const focusHistory = [];
  const confirms = [];
  const sampleVm = {
    isGazeControl: true,
    totalOwned: 3,
    mailPending: 1,
    availableShips: 40,
    researchValue: 20,
    researchCostLabel: 'x0.94',
    fleetDamageLabel: '舰队完好',
    autoHarvestStatus: '6 秒后自动收获',
    nextObjectiveTitle: '月镜港',
    resourceItems: [
      { value: '137' },
      { value: '190' },
      { value: '127' },
      { value: '40' },
    ],
  };

  const ctrl = new BridgeConsoleController({
    width: 456,
    height: 316,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
    getViewModel: () => sampleVm,
    onFocusChange: (id) => focusHistory.push(id),
    onConfirm: (id, slot) => confirms.push([id, slot.zone]),
  });

  // Start in gaze mode with collapse animation from bridge-center
  ctrl.start({ isGazeMode: true, initialYaw: 0, initialPitch: 0, collapseFromZone: 'bridge-center' });
  assert.ok(ctrl.transition && ctrl.transition.kind === 'collapse');
  assert.ok(ctx.calls.some(([name]) => name === 'flush'));

  // Finish collapse animation -> 500ms transition delay prevents immediate bounce back into bridge-center
  clock += CONSOLE_CONFIG.collapseMs + 20;
  ctrl.step(clock);
  assert.equal(ctrl.transition, null);
  assert.equal(ctrl.focusedId, '');
  assert.equal(confirms.length, 0);

  // Turn head left & slightly down toward Port Wing Console (01 左舷总览):
  // stays blocked during the first 500ms delay, then locks cleanly after 500ms expires
  ctrl.setGazeAngles(degToRad(-17), degToRad(-5.5));
  for (let i = 0; i < 12; i += 1) {
    clock += 36; // 432ms < 500ms
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusedId, '', 'must stay blocked during the 0.5s post-collapse transition delay');
  for (let i = 0; i < 6; i += 1) {
    clock += 36; // reaches 648ms > 500ms
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusedId, 'bridge-hub-left');
  assert.ok(focusHistory.includes('bridge-hub-left'));
  assert.equal(confirms.length, 0);

  // Extended dwell: must NOT fire at old 800ms timing, confirms after CONSOLE_CONFIG.dwellMs (1100ms) + confirmFrameMs
  assert.ok(CONSOLE_CONFIG.dwellMs >= 1050, 'console dwell should be extended past previous 800ms');
  clock += 880;
  ctrl.step(clock);
  assert.equal(ctrl.transition, null, 'console must not expand at old 800ms+60ms timing');
  clock += CONSOLE_CONFIG.dwellMs + CONSOLE_CONFIG.confirmFrameMs - 860;
  ctrl.step(clock);
  assert.ok(ctrl.transition && ctrl.transition.kind === 'expand');
  assert.equal(ctrl.transition.targetId, 'bridge-hub-left');
  assert.equal(confirms.length, 0, 'onConfirm must wait until 3D expand animation completes');

  // Complete expand animation -> hands off to fixed bridge-left panel
  clock += CONSOLE_CONFIG.expandMs + 20;
  ctrl.step(clock);
  assert.deepEqual(confirms, [['bridge-hub-left', 'bridge-left']]);

  // Temple mode orbits camera smoothly in both yaw & pitch toward focused station without any gaze reticle
  ctx.calls.length = 0;
  ctrl.start({ isGazeMode: false, initialFocusId: 'bridge-hub-center' });
  assert.equal(ctrl.focusedId, 'bridge-hub-center');
  ctrl.setTempleFocus('bridge-hub-right');
  for (let i = 0; i < 20; i += 1) {
    clock += 36;
    ctrl.step(clock);
  }
  assert.ok(ctrl.camYaw > degToRad(15), 'temple focus on starboard wing must swing camera yaw right');
  assert.ok(ctrl.camPitch < degToRad(-3), 'temple focus on starboard wing must pitch camera slightly down');

  ctrl.setTempleFocus('bridge-hub-menu');
  for (let i = 0; i < 20; i += 1) {
    clock += 36;
    ctrl.step(clock);
  }
  assert.ok(ctrl.camYaw < degToRad(-12), 'temple focus on overhead menu pod must swing camera yaw left');
  assert.ok(ctrl.camPitch > degToRad(6), 'temple focus on overhead menu pod must pitch camera up');

  // Direct draw helper draws active expedition & normal frames cleanly with exactly 1 flush
  ctx.calls.length = 0;
  drawBridgeConsole(ctx, {
    width: 456,
    height: 316,
    camYaw: 0,
    camPitch: 0,
    focusedId: 'bridge-hub-center',
    dwellProgress: 0.6,
    showCrosshair: true,
    viewModel: {
      ...sampleVm,
      hasActiveExpedition: true,
      travelData: { targetName: '月镜港', progress: 45, secondsLeft: 6 },
    },
  });
  assert.equal(ctx.calls.filter(([name]) => name === 'flush').length, 1);
  ctrl.stop();
});

test('BridgeConsoleController optimizes draw calls, sleeps when idle, and avoids redundant flush on expand handoff', () => {
  const ctx = createFakeConsoleCtx();
  const sampleVm = {
    isGazeControl: true,
    totalOwned: 5,
    mailPending: 2,
    availableShips: 60,
    researchValue: 40,
    researchCostLabel: 'x0.87',
    fleetDamageLabel: '舰队完好',
    autoHarvestStatus: '5 秒后自动收获',
    nextObjectiveTitle: '月镜港',
    resourceItems: [{ value: '200' }, { value: '240' }, { value: '180' }, { value: '60' }],
  };

  // 1. Batched draw-call budget stays lean (< 68 stroke/fill raster ops per full 3D frame, zero clip/save)
  drawBridgeConsole(ctx, {
    width: 456,
    height: 316,
    camYaw: 0,
    camPitch: 0,
    focusedId: 'bridge-hub-center',
    dwellProgress: 0.5,
    showCrosshair: true,
    viewModel: sampleVm,
  });
  const rasterOps = ctx.calls.filter(([name]) => name === 'stroke' || name === 'fill' || name === 'fillRect').length;
  assert.ok(rasterOps <= 68, `expected batched 3D console frame <= 68 raster ops, got ${rasterOps}`);
  assert.equal(ctx.calls.filter(([name]) => name === 'flush').length, 1);

  // Mid-expand morph frame sheds invisible fading background details so transition stays smooth
  ctx.calls.length = 0;
  drawBridgeConsole(ctx, {
    width: 456,
    height: 316,
    camYaw: 0,
    camPitch: 0,
    focusedId: 'bridge-hub-left',
    dwellProgress: 1,
    showCrosshair: true,
    viewModel: sampleVm,
    transition: { kind: 'expand', targetId: 'bridge-hub-left', progress: 0.65 },
  });
  const morphRasterOps = ctx.calls.filter(([name]) => name === 'stroke' || name === 'fill' || name === 'fillRect').length;
  const morphTextOps = ctx.calls.filter(([name]) => name === 'fillText').length;
  assert.ok(morphRasterOps <= 36, `expected mid-expand transition <= 36 raster ops, got ${morphRasterOps}`);
  assert.ok(morphTextOps <= 10, `expected mid-expand transition <= 10 text draws, got ${morphTextOps}`);

  // 2. Idle gaze console sleeps at 0 scheduled frames once settled & not dwelling, waking immediately on movement
  let clock = 2000;
  let scheduledCount = 0;
  let lastScheduledDelay = -1;
  let confirmCalls = 0;
  let controllerRef = null;
  const ctrl = new BridgeConsoleController({
    width: 456,
    height: 316,
    now: () => clock,
    scheduleFrame: (_fn, delayMs) => {
      scheduledCount += 1;
      lastScheduledDelay = delayMs;
      return { id: scheduledCount };
    },
    cancelFrame: () => {},
    createCanvas: () => ctx,
    getViewModel: () => sampleVm,
    onConfirm: () => {
      confirmCalls += 1;
      // Simulate real page navigation immediately stopping the console on expand completion
      controllerRef.stop({ skipClear: true });
    },
  });
  controllerRef = ctrl;

  // Direct entry (e.g. menu -> bridge-hub) schedules a single 500ms transition-delay wakeup (zero 30fps busy-looping)
  ctrl.start({ isGazeMode: true, initialYaw: 0, initialPitch: 0 });
  assert.equal(scheduledCount, 1, 'direct entry should schedule a single 500ms unlock timer without busy-looping');
  assert.equal(lastScheduledDelay, CONSOLE_CONFIG.transitionDelayMs);
  assert.equal(ctrl.focusedId, '', 'gaze resting on center panel must not focus immediately on entry');

  // Tiny sensor jitter below deadband does not wake the frame loop
  ctrl.setGazeAngles(0.001, -0.001);
  assert.equal(scheduledCount, 1, 'sub-deadband IMU noise must not wake 3D redraw loop');

  // Real head turn wakes loop immediately (preempting the 500ms timer), stays blocked until 500ms, then locks onto left wing
  ctrl.setGazeAngles(degToRad(-17), degToRad(-5.5));
  assert.ok(scheduledCount > 1, 'meaningful gaze turn must wake frame loop');
  assert.equal(lastScheduledDelay, CONSOLE_CONFIG.mountRetryMs);
  for (let i = 0; i < 14; i += 1) {
    clock += 33; // 462ms < 500ms
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusedId, '', 'must stay blocked throughout the 500ms entry delay');
  for (let i = 0; i < 4; i += 1) {
    clock += 33; // 594ms > 500ms
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusedId, 'bridge-hub-left');

  // Dwell completion starts expand on the same tick with fast transition pacing
  clock += CONSOLE_CONFIG.dwellMs + CONSOLE_CONFIG.confirmFrameMs + 10;
  ctrl.step(clock);
  assert.equal(ctrl.transition?.kind, 'expand');
  assert.ok(lastScheduledDelay <= CONSOLE_CONFIG.transitionFrameIntervalMs);

  // Expand completion hands off to onConfirm without a wasted extra canvas flush when controller stops
  ctx.calls.length = 0;
  clock += CONSOLE_CONFIG.expandMs + 10;
  ctrl.step(clock);
  assert.equal(confirmCalls, 1);
  assert.equal(ctrl.active, false);
  assert.equal(ctx.calls.filter(([name]) => name === 'flush').length, 0, 'must not flush canvas right as page unmounts it');

  // Once 500ms delay passes and gaze rests on empty space, console sleeps at 0 scheduled frames
  scheduledCount = 0;
  ctrl.start({ isGazeMode: true, initialYaw: 0, initialPitch: degToRad(-14) });
  assert.equal(scheduledCount, 1);
  clock += CONSOLE_CONFIG.transitionDelayMs + 20;
  scheduledCount = 0;
  ctrl.step(clock);
  assert.equal(ctrl.focusedId, '');
  assert.equal(scheduledCount, 0, 'settled unfocused console should sleep with 0 scheduled frames');
});
