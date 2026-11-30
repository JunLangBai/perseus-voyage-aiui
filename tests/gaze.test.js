import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anglesToCursor,
  applySoftEdgeFollow,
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
  clock += GAZE_CONFIG.repeatCooldownMs + 10;
  ctrl.step(clock);
  clock += GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.deepEqual(confirms, ['btn-a', 'btn-plus', 'btn-plus']);

  assert.equal(hitTestTarget(targets, 100, 140)?.id, 'btn-a');
  assert.equal(hitTestTarget(targets, 10, 10), null);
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
  clock += GAZE_CONFIG.repeatCooldownMs + 10;
  ctrl.step(clock);
  clock += GAZE_CONFIG.dwellMs + GAZE_CONFIG.confirmFrameMs + 20;
  ctrl.step(clock);
  assert.equal(builds, 2);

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

test('GazeAimController centers reticle on module entry and restores original hub spatial space on return (quaternion + gyro + simulated)', () => {
  // 1. Quaternion sensor path: look top-left -> enter Settings (centered!) -> shift head to bottom-right -> return to console (bottom-right!)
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

  // Establish initial hub origin facing straight ahead (0°, 0°)
  sensor.quaternion = yawPitchQuaternion(0, 0);
  sensor.emit('reading');
  ctrl.enterHubSpace();
  assert.ok(Math.abs(ctrl.yaw) < 0.01 && Math.abs(ctrl.pitch) < 0.01);

  // External canvas watchdog throttles to low frequency (240ms) to avoid 30Hz timer contention
  ctrl.step(clock);
  assert.equal(delays[delays.length - 1], 240);

  // User looks at top-left Settings pod (-17° yaw, +10° pitch)
  sensor.quaternion = yawPitchQuaternion(-17, 10);
  clock += 33;
  sensor.emit('reading');
  assert.ok(degrees(ctrl.yaw) < -15 && degrees(ctrl.pitch) > 8);

  // Enter Settings module: save hub anchor, center reticle at (240, 176), and wake immediately (0ms)
  onHub = false;
  ctrl.saveHubAnchor();
  ctrl.enterModuleCenter();
  assert.equal(ctrl.x, 240);
  assert.equal(ctrl.y, 176);
  assert.equal(ctrl.yaw, 0);
  assert.equal(ctrl.pitch, 0);
  assert.equal(delays[delays.length - 1], 0, 'entering module must wake gaze loop immediately');

  // Even while head is still physically at top-left (-17°, +10°), reticle stays dead-center in Settings!
  clock += 33;
  sensor.emit('reading');
  assert.ok(Math.abs(ctrl.targetX - 240) < 1 && Math.abs(ctrl.targetY - 176) < 1);

  // While operating inside Settings, user's gaze shifts toward the original console's bottom-right (+18° yaw, -7° pitch)
  sensor.quaternion = yawPitchQuaternion(18, -7);
  clock += 33;
  sensor.emit('reading');

  // Navigating to a nested sub-module re-centers again WITHOUT overwriting saved hubAnchor
  ctrl.enterModuleCenter();
  assert.equal(ctrl.x, 240);
  assert.equal(ctrl.y, 176);

  // Return to main console: restores original hub space -> user is looking at bottom-right (+18°, -7°)!
  onHub = true;
  ctrl.enterHubSpace();
  assert.ok(Math.abs(degrees(ctrl.yaw) - 18) < 1.2, `expected restored hub yaw ~+18°, got ${degrees(ctrl.yaw).toFixed(2)}°`);
  assert.ok(Math.abs(degrees(ctrl.pitch) + 7) < 1.2, `expected restored hub pitch ~-7°, got ${degrees(ctrl.pitch).toFixed(2)}°`);
  ctrl.stop();

  // 2. Simulated angles path (preview yaw/pitch sliders): same behavior
  const simCtrl = new GazeAimController({
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
  });
  simCtrl.start({ simulated: true });
  simCtrl.enterHubSpace();
  simCtrl.setSimulatedAngles(radians(-17), radians(10), clock);
  simCtrl.saveHubAnchor();
  simCtrl.enterModuleCenter();
  assert.equal(simCtrl.x, 240);
  assert.equal(simCtrl.y, 176);
  // Shift simulated world pose to bottom-right (+18°, -7°) while inside module
  simCtrl.setSimulatedAngles(radians(18), radians(-7), clock + 33);
  simCtrl.enterHubSpace();
  assert.ok(Math.abs(degrees(simCtrl.yaw) - 18) < 0.5);
  assert.ok(Math.abs(degrees(simCtrl.pitch) + 7) < 0.5);
  simCtrl.stop();

  // 3. Gyroscope fallback path: tracks continuous world angle across module center & hub restore
  const gyros = [];
  const gyroCtrl = new GazeAimController({
    env: {
      Gyroscope: class extends FakeSensor {
        constructor(opts) {
          super(opts);
          gyros.push(this);
        }
      },
    },
    width: 480,
    height: 352,
    now: () => clock,
    scheduleFrame: () => ({ id: 1 }),
    cancelFrame: () => {},
    createCanvas: () => ctx,
  });
  gyroCtrl.start();
  const gyro = gyros[0];
  gyro.hasReading = true;
  gyro.emit('reading');
  gyroCtrl.enterHubSpace();
  // Turn left & up on hub: gy > 0 decreases yaw (left), gx > 0 increases pitch (up)
  gyro.y = 4.0;
  gyro.x = 2.0;
  for (let i = 0; i < 2; i += 1) {
    clock += 40;
    gyro.emit('reading');
  }
  assert.ok(gyroCtrl.yaw < -0.25 && gyroCtrl.pitch > 0.10);
  gyroCtrl.saveHubAnchor();
  gyroCtrl.enterModuleCenter();
  assert.equal(gyroCtrl.yaw, 0);
  assert.equal(gyroCtrl.pitch, 0);
  // Rotate right & down inside module past center into original console's bottom-right
  gyro.y = -6.0;
  gyro.x = -3.0;
  for (let i = 0; i < 3; i += 1) {
    clock += 40;
    gyro.emit('reading');
  }
  gyroCtrl.enterHubSpace();
  assert.ok(gyroCtrl.yaw > 0.25, `gyro restored hub yaw should be right (>0.25), got ${gyroCtrl.yaw}`);
  assert.ok(gyroCtrl.pitch < -0.10, `gyro restored hub pitch should be down (<-0.10), got ${gyroCtrl.pitch}`);
  gyroCtrl.stop();
});

