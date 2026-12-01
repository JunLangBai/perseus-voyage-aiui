import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anglesToCursor,
  applySoftEdgeFollow,
  computeRepeatTiming,
  cursorToAngles,
  GAZE_CONFIG,
  referenceQuaternionForAngles,
  relativeGazeAngles,
  smoothGazeAngles,
} from '../interaction/gaze.js';
import { GazeAimController, hitTestTarget } from '../interaction/spatial-controller.js';
import {
  drawBattleCutscene,
  drawColonizeCutscene,
  drawWarpTunnel,
} from '../interaction/cutscene-renderer.js';

const radians = (degrees) => (degrees * Math.PI) / 180;
const degrees = (value) => (value * 180) / Math.PI;

function axisAngleQuaternion(axis, angle) {
  const halfAngle = angle / 2;
  const length = Math.hypot(...axis);
  const scale = Math.sin(halfAngle) / length;
  return [
    axis[0] * scale,
    axis[1] * scale,
    axis[2] * scale,
    Math.cos(halfAngle),
  ];
}

function createFakeCanvasContext() {
  const calls = [];
  return {
    calls,
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    clearRect(...args) { calls.push(['clearRect', ...args]); },
    fillRect(...args) { calls.push(['fillRect', ...args]); },
    beginPath() { calls.push(['beginPath']); },
    closePath() { calls.push(['closePath']); },
    arc(...args) { calls.push(['arc', ...args]); },
    ellipse(...args) { calls.push(['ellipse', ...args]); },
    quadraticCurveTo(...args) { calls.push(['quadraticCurveTo', ...args]); },
    moveTo(...args) { calls.push(['moveTo', ...args]); },
    lineTo(...args) { calls.push(['lineTo', ...args]); },
    setLineDash(...args) { calls.push(['setLineDash', ...args]); },
    stroke() { calls.push(['stroke']); },
    fill() { calls.push(['fill']); },
    flush() { calls.push(['flush']); },
  };
}

class FakeSensor {
  constructor(options = {}) {
    this.options = options;
    this.listeners = new Map();
    this.started = 0;
    this.stopped = 0;
    this.hasReading = false;
    this.quaternion = null;
    this.x = 0;
    this.y = 0;
    this.z = 0;
  }

  addEventListener(name, fn) {
    this.listeners.set(name, fn);
  }

  removeEventListener(name, fn) {
    if (this.listeners.get(name) === fn) this.listeners.delete(name);
  }

  start() {
    this.started += 1;
  }

  stop() {
    this.stopped += 1;
  }

  emit(name) {
    this.listeners.get(name)?.();
  }
}

test('relative head pose extracts signed horizontal yaw and vertical pitch matching Karaoke aim math', () => {
  const turnedLeft = relativeGazeAngles(
    [0, 0, 0, 1],
    axisAngleQuaternion([0, 1, 0], radians(10)),
  );
  const turnedRight = relativeGazeAngles(
    [0, 0, 0, 1],
    axisAngleQuaternion([0, 1, 0], radians(-10)),
  );
  const pitchedUp = relativeGazeAngles(
    [0, 0, 0, 1],
    axisAngleQuaternion([1, 0, 0], radians(8)),
  );

  assert.ok(Math.abs(degrees(turnedLeft.yaw) + 10) < 0.01);
  assert.ok(Math.abs(degrees(turnedRight.yaw) - 10) < 0.01);
  assert.ok(Math.abs(degrees(pitchedUp.pitch) - 8) < 0.01);
});

test('relativeGazeAngles ignores quaternion sign flips and rejects malformed samples', () => {
  const current = axisAngleQuaternion([0, 0, 1], radians(6));
  const flipped = current.map((component) => -component);
  const normal = relativeGazeAngles([0, 0, 0, 1], current);
  const opposite = relativeGazeAngles([0, 0, 0, 1], flipped);

  assert.ok(Math.abs(normal.yaw - opposite.yaw) < 0.001);
  assert.ok(Math.abs(normal.pitch - opposite.pitch) < 0.001);
  assert.equal(relativeGazeAngles([0, 0, 0, 0], current), null);
  assert.equal(relativeGazeAngles([0, 0, 0, 1], [1, NaN, 0, 1]), null);
});

test('cursor angle mapping round-trips cleanly and soft edge-follow keeps reticle responsive', () => {
  const mapped = anglesToCursor(0.15, -0.1, 480, 352);
  const back = cursorToAngles(mapped.x, mapped.y, 480, 352);
  assert.ok(Math.abs(back.yaw - 0.15) < 0.001);
  assert.ok(Math.abs(back.pitch - (-0.1)) < 0.001);

  const clamped = applySoftEdgeFollow(0.9, 0, 0, 0, 0.36, 0.28);
  assert.equal(clamped.yaw, 0.36);
  // Turning back slightly from 0.9 to 0.8 immediately pulls yaw inside 0.36 without dead-zone travel
  const returning = applySoftEdgeFollow(0.8, 0, clamped.yawOffset, clamped.pitchOffset, 0.36, 0.28);
  assert.ok(Math.abs(returning.yaw - 0.26) < 0.001);

  const smoothed = smoothGazeAngles({ yaw: 0, pitch: 0 }, { yaw: 0.2, pitch: -0.1 }, 0.25);
  assert.ok(smoothed.yaw > 0 && smoothed.yaw < 0.2);
  const ref = referenceQuaternionForAngles(axisAngleQuaternion([0, 1, 0], radians(-20)), radians(10), 0);
  assert.ok(ref);
});

test('GazeAimController cascades AbsoluteOrientationSensor -> page.orientationSensor -> Gyroscope -> fallback on timeout/error', () => {
  let clock = 1000;
  const scheduled = [];
  const createdAbsolute = [];
  const createdGyro = [];
  let worldEnabled = 0;
  let worldDisabled = 0;
  const pageSensor = new FakeSensor();
  const page = {
    orientationSensor: pageSensor,
    enableWorldAwareness() { worldEnabled += 1; },
    disableWorldAwareness() { worldDisabled += 1; },
  };
  const modes = [];
  const fallbacks = [];
  const ctx = createFakeCanvasContext();

  const env = {
    AbsoluteOrientationSensor: class extends FakeSensor {
      constructor(opts) {
        super(opts);
        createdAbsolute.push(this);
      }
    },
    Gyroscope: class extends FakeSensor {
      constructor(opts) {
        super(opts);
        createdGyro.push(this);
      }
    },
  };

  const ctrl = new GazeAimController({
    env,
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: (fn) => {
      const token = { id: scheduled.length + 1, fn };
      scheduled.push(token);
      return token;
    },
    cancelFrame: () => {},
    getPage: () => page,
    createCanvas: () => ctx,
    onModeChange: (mode, kind) => modes.push([mode, kind]),
    onFallback: (msg) => fallbacks.push(msg),
  });

  // Tier 1: AbsoluteOrientationSensor starts at 60Hz
  assert.equal(ctrl.start(), true);
  assert.equal(createdAbsolute.length, 1);
  assert.equal(createdAbsolute[0].options.frequency, GAZE_CONFIG.frequency);
  assert.equal(ctrl.sensorKind, 'absolute');

  // Watchdog: > 900ms with no reading cascades to Tier 2 (page.enableWorldAwareness)
  clock += GAZE_CONFIG.sensorTimeoutMs + 50;
  ctrl.step(clock);
  assert.equal(createdAbsolute[0].stopped, 1);
  assert.equal(worldEnabled, 1);
  assert.equal(ctrl.sensorKind, 'page');

  // Tier 2 error cascades to Tier 3 (Gyroscope) and calls disableWorldAwareness
  pageSensor.emit('error');
  assert.equal(worldDisabled, 1);
  assert.equal(createdGyro.length, 1);
  assert.equal(ctrl.sensorKind, 'gyro');

  // Tier 3 receives real readings -> activates gaze control and moves cursor
  createdGyro[0].hasReading = true;
  createdGyro[0].x = 0;
  createdGyro[0].y = -2.0; // turning right increases yaw
  createdGyro[0].z = 0;
  clock += 20;
  createdGyro[0].emit('reading');
  clock += 40;
  createdGyro[0].emit('reading');
  assert.equal(ctrl.mode, 'active');
  assert.ok(ctrl.targetX > 240, 'gyro right-turn reading should shift targetX right');

  // Tier 3 error finally triggers fallback mode and clears canvas
  createdGyro[0].emit('error');
  assert.equal(ctrl.fallback, true);
  assert.equal(ctrl.mode, 'fallback');
  assert.equal(fallbacks.length, 1);
  assert.ok(modes.some(([m]) => m === 'fallback'));
});

test('GazeAimController requires movement after transition, dwells full circle to confirm, and supports repeatable step buttons', () => {
  let clock = 2000;
  const ctx = createFakeCanvasContext();
  const focusHistory = [];
  const confirms = [];
  const targets = [
    { id: 'btn-a', x: 40, y: 120, width: 140, height: 48, label: '按钮A' },
    { id: 'btn-plus', x: 300, y: 120, width: 112, height: 54, label: '+10', repeatable: true },
  ];

  const ctrl = new GazeAimController({
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
    getTargets: () => targets,
    onFocusChange: (id) => focusHistory.push(id),
    onConfirm: (id) => confirms.push(id),
  });

  ctrl.start({ simulated: true });
  // Initially blocked at center (240, 176) by requireMove()
  ctrl.step(clock);
  assert.equal(focusHistory.length, 0);

  // Move cursor onto btn-a (110, 144) — distance > 14px unlocks requireMove()
  ctrl.setSimulatedCursor(110, 144, clock);
  for (let i = 0; i < 15; i += 1) {
    clock += 16;
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusId, 'btn-a');
  assert.equal(confirms.length, 0);

  // Dwell past dwellMs + confirmFrameMs confirms exactly once and latches
  clock += GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.deepEqual(confirms, ['btn-a']);

  // Staying on btn-a does NOT re-trigger because it is latched
  clock += GAZE_CONFIG.dwellMs + 300;
  ctrl.step(clock);
  assert.deepEqual(confirms, ['btn-a']);

  // Move onto repeatable btn-plus (356, 147): confirms repeatedly after cooldown
  ctrl.setSimulatedCursor(356, 147, clock);
  for (let i = 0; i < 20; i += 1) {
    clock += 16;
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusId, 'btn-plus');
  clock += GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.deepEqual(confirms, ['btn-a', 'btn-plus']);

  // Pass cooldown + another dwell cycle -> triggers second repeat
  const secondTiming = ctrl.getRepeatTiming(1);
  clock += secondTiming.cooldownMs + 10;
  ctrl.step(clock);
  clock += secondTiming.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.deepEqual(confirms, ['btn-a', 'btn-plus', 'btn-plus']);

  assert.equal(hitTestTarget(targets, 100, 140)?.id, 'btn-a');
  assert.equal(hitTestTarget(targets, 10, 10), null);
});

test('extended normal button dwell and progressive repeat acceleration ramp from normal speed to gently faster cap', () => {
  assert.ok(GAZE_CONFIG.dwellMs >= 1150, 'normal button dwell should be extended past previous 850ms');
  assert.equal(GAZE_CONFIG.transitionDelayMs, 500);

  // Verify pure progressive ramp curve
  const t0 = computeRepeatTiming(0);
  const t1 = computeRepeatTiming(1);
  const t2 = computeRepeatTiming(2);
  const t3 = computeRepeatTiming(3);
  const t4 = computeRepeatTiming(4);
  const t5 = computeRepeatTiming(5);
  const t8 = computeRepeatTiming(8);
  assert.equal(t0.dwellMs, GAZE_CONFIG.dwellMs);
  assert.equal(t0.cooldownMs, 0);
  const totals = [t0, t1, t2, t3, t4, t5].map((t) => t.cooldownMs + t.dwellMs);
  for (let i = 1; i < totals.length; i += 1) {
    assert.ok(totals[i] < totals[i - 1], `repeat step ${i} total cycle must strictly accelerate`);
  }
  assert.equal(t5.dwellMs, GAZE_CONFIG.repeatMinDwellMs);
  assert.equal(t5.cooldownMs, GAZE_CONFIG.repeatMinCooldownMs);
  assert.deepEqual(t8, t5, 'acceleration must cap at the gentle cruise floor');

  let clock = 4000;
  const ctx = createFakeCanvasContext();
  const confirmTimes = [];
  const targets = [
    { id: 'btn-normal', x: 40, y: 120, width: 120, height: 48, label: '普通按钮' },
    { id: 'bridge-right-build', x: 280, y: 120, width: 140, height: 48, label: '建造 20 艘舰船', repeatable: true },
  ];

  const ctrl = new GazeAimController({
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
    getTargets: () => targets,
    onConfirm: (id) => {
      confirmTimes.push({ id, at: clock });
      return true;
    },
  });

  ctrl.start({ simulated: true });
  // Normal button must NOT confirm at old 850ms duration
  ctrl.setSimulatedCursor(100, 144, clock);
  for (let i = 0; i < 15; i += 1) {
    clock += 16;
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusId, 'btn-normal');
  const normalFocusStart = ctrl.focusSince;
  clock = normalFocusStart + 950;
  ctrl.step(clock);
  assert.equal(confirmTimes.length, 0, 'normal button must not fire at old 850ms+80ms timing');
  clock = normalFocusStart + GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 5;
  ctrl.step(clock);
  assert.equal(confirmTimes.length, 1);
  assert.equal(confirmTimes[0].id, 'btn-normal');

  // Repeatable build button: 1st click takes full normal button duration, then gradually accelerates
  confirmTimes.length = 0;
  ctrl.setSimulatedCursor(350, 144, clock);
  for (let i = 0; i < 18; i += 1) {
    clock += 16;
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusId, 'bridge-right-build');
  assert.equal(ctrl.repeatCount, 0);

  // At 1050ms, 1st click on repeatable button has NOT fired yet (matches normal button duration)
  const buildFocusStart = ctrl.focusSince;
  clock = buildFocusStart + 1050;
  ctrl.step(clock);
  assert.equal(confirmTimes.length, 0, '1st trigger of repeatable button must use full normal dwell duration');

  // Drive frame-by-frame at 20ms to measure actual consecutive intervals across 7 triggers
  while (confirmTimes.length < 7) {
    clock += 20;
    ctrl.step(clock);
  }
  const intervals = [];
  for (let i = 1; i < confirmTimes.length; i += 1) {
    intervals.push(confirmTimes[i].at - confirmTimes[i - 1].at);
  }
  // Intervals gradually shorten across early repeats and stabilize at the slightly faster cruise speed
  assert.ok(intervals[0] > intervals[2], 'consecutive clicks must gradually accelerate');
  assert.ok(intervals[2] > intervals[4], 'acceleration continues smoothly across repeats');
  assert.ok(Math.abs(intervals[5] - intervals[4]) <= 40, 'cruise speed stabilizes at the gentle floor');
  assert.ok(intervals[5] >= 840 && intervals[5] <= 980, `capped cruise interval should be gently faster (~900ms), got ${intervals[5]}`);

  // Looking away resets acceleration back to 0 (normal button speed on re-entry)
  ctrl.setSimulatedCursor(240, 20, clock);
  for (let i = 0; i < 18; i += 1) {
    clock += 16;
    ctrl.step(clock);
  }
  assert.equal(ctrl.focusId, '');
  assert.equal(ctrl.repeatCount, 0);
});

test('GazeAimController enforces 0.5s transition delay and snaps stale cursor when returning from external canvas', () => {
  let clock = 8000;
  const ctx = createFakeCanvasContext();
  const confirms = [];
  let onHub = true;
  const targets = [
    { id: 'menu-continue', x: 12, y: 114, width: 224, height: 44, label: '继续远征' },
  ];

  const ctrl = new GazeAimController({
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
    isExternalCanvas: () => onHub,
    getTargets: () => targets,
    onConfirm: (id) => confirms.push(id),
  });

  ctrl.start({ simulated: true });
  // While on 3D bridge hub, live gaze targets top-left (100, 136), directly over menu-continue
  ctrl.setSimulatedCursor(100, 136, clock);
  ctrl.step(clock);
  assert.equal(ctrl.x, 240, 'cursor stays parked while external 3D hub owns canvas');

  // Switch from bridge-hub to menu: snapCursor aligns reticle to live gaze and enforces full 500ms delay
  onHub = false;
  ctrl.beginTransitionDelay(GAZE_CONFIG.transitionDelayMs, { snapCursor: true, now: clock });
  assert.equal(ctrl.x, 100);
  assert.equal(ctrl.y, 136);

  // Even with gaze directly on menu-continue (and moving slightly within it), must stay blocked for full 500ms
  for (const dt of [0, 100, 250, 480]) {
    ctrl.setSimulatedCursor(100 + (dt > 100 ? 18 : 0), 136, clock + dt);
    ctrl.step(clock + dt);
    assert.equal(ctrl.focusId, '', `must not enter focus/click state at +${dt}ms`);
    assert.equal(confirms.length, 0);
  }

  // Right after 500ms, focus unlocks and dwell starts fresh from 0%
  clock += 510;
  ctrl.step(clock);
  assert.equal(ctrl.focusId, 'menu-continue');
  assert.equal(ctrl.focusSince, clock);
  assert.equal(confirms.length, 0);

  // Requires full extended dwell AFTER the 500ms delay to confirm
  clock += GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 10;
  ctrl.step(clock);
  assert.deepEqual(confirms, ['menu-continue']);
});

test('GazeAimController latches repeatable target when onConfirm returns false and skips redundant stationary flushes', () => {
  let clock = 5000;
  const ctx = createFakeCanvasContext();
  let builds = 0;
  const targets = [
    { id: 'bridge-right-build', x: 20, y: 120, width: 140, height: 46, label: '建造 20 艘舰船', repeatable: true },
  ];

  const ctrl = new GazeAimController({
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
    getTargets: () => targets,
    onConfirm: () => {
      builds += 1;
      return builds < 2; // 2nd call returns false (out of resources)
    },
  });

  ctrl.start({ simulated: true });
  ctrl.setSimulatedCursor(90, 140, clock);
  for (let i = 0; i < 15; i += 1) {
    clock += 33;
    ctrl.step(clock);
  }
  // 1st repeat confirm succeeds
  clock += GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.equal(builds, 1);

  // 2nd repeat confirm returns false -> latches cleanly
  const secondTiming = ctrl.getRepeatTiming(1);
  clock += secondTiming.cooldownMs + 10;
  ctrl.step(clock);
  clock += secondTiming.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.equal(builds, 2);
  assert.equal(ctrl.repeatCount, 0);

  // Staying on button after latch must NOT spam confirms or Canvas flushes
  const flushesBefore = ctx.calls.filter(([name]) => name === 'flush').length;
  clock += GAZE_CONFIG.repeatCooldownMs + GAZE_CONFIG.dwellMs + 300;
  ctrl.step(clock);
  const flushesAfter = ctx.calls.filter(([name]) => name === 'flush').length;
  assert.equal(builds, 2);
  assert.ok(flushesAfter <= flushesBefore + 1);
});

test('cutscene renderer draws warp tunnel, colonization CG, and orbital battle CG cleanly', () => {
  const ctx = createFakeCanvasContext();
  drawWarpTunnel(ctx, 456, 152, 1200, 0.55);
  assert.ok(ctx.calls.some(([name]) => name === 'flush'));

  ctx.calls.length = 0;
  drawColonizeCutscene(ctx, 456, 224, 0.6, { won: true });
  drawColonizeCutscene(ctx, 456, 224, 0.7, { won: false });
  assert.equal(ctx.calls.filter(([name]) => name === 'flush').length, 2);

  ctx.calls.length = 0;
  drawBattleCutscene(ctx, 456, 224, 0.5, { won: true, cgType: 'victory', originOwner: 'starCore' });
  drawBattleCutscene(ctx, 456, 224, 0.85, { won: false, cgType: 'defeat', originOwner: 'heavyWall' });
  assert.equal(ctx.calls.filter(([name]) => name === 'flush').length, 2);
});

function multiplyQuat(left, right) {
  const [lx, ly, lz, lw] = left;
  const [rx, ry, rz, rw] = right;
  return [
    lw * rx + lx * rw + ly * rz - lz * ry,
    lw * ry - lx * rz + ly * rw + lz * rx,
    lw * rz + lx * ry - ly * rx + lz * rw,
    lw * rw - lx * rx - ly * ry - lz * rz,
  ];
}

function yawPitchQuaternion(yawDeg, pitchDeg) {
  const qYaw = axisAngleQuaternion([0, 1, 0], radians(-yawDeg));
  const qPitch = axisAngleQuaternion([1, 0, 0], radians(pitchDeg));
  return multiplyQuat(qYaw, qPitch);
}

test('GazeAimController throttles external-canvas watchdog to 240ms, wakes immediately on 2D return, and preserves continuous spatial pose', () => {
  let clock = 1000;
  const createdSensors = [];
  const delays = [];
  let onHub = true;
  const ctx = createFakeCanvasContext();
  const env = {
    AbsoluteOrientationSensor: class extends FakeSensor {
      constructor(opts) {
        super(opts);
        createdSensors.push(this);
      }
    },
  };
  const ctrl = new GazeAimController({
    env,
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: (_fn, delayMs) => {
      delays.push(delayMs);
      return { id: delays.length };
    },
    cancelFrame: () => {},
    createCanvas: () => ctx,
    isExternalCanvas: () => onHub,
  });

  ctrl.start();
  const sensor = createdSensors[0];
  sensor.hasReading = true;

  // Initial pose at forward center (0°, 0°)
  sensor.quaternion = yawPitchQuaternion(0, 0);
  sensor.emit('reading');
  assert.ok(Math.abs(ctrl.yaw) < 0.01 && Math.abs(ctrl.pitch) < 0.01);

  // While external 3D console owns canvas, 2D controller throttles to 240ms watchdog
  ctrl.step(clock);
  assert.equal(delays[delays.length - 1], 240);

  // Turn head to top-left (-17° yaw, +10° pitch): continuous pose stays intact across module entry
  sensor.quaternion = yawPitchQuaternion(-17, 10);
  clock += 33;
  sensor.emit('reading');
  assert.ok(degrees(ctrl.yaw) < -15 && degrees(ctrl.pitch) > 8);

  // Leaving 3D hub calls requireMove() + wake() -> 0ms immediate resume without overriding pose
  onHub = false;
  ctrl.requireMove();
  ctrl.wake();
  assert.equal(delays[delays.length - 1], 0, 'leaving external canvas must wake 2D gaze loop immediately');
  assert.ok(degrees(ctrl.yaw) < -15 && degrees(ctrl.pitch) > 8, 'continuous gaze angles remain preserved');
  ctrl.stop();
});

