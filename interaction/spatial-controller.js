// Rokid Glasses Full-Screen Gaze Reticle & 3-Tier Sensor Controller
// Directly modeled on Karaoke/utils/songChoice.js:
// 1. Sensor fallback chain: AbsoluteOrientationSensor (60Hz) -> page.enableWorldAwareness().orientationSensor -> Gyroscope (60Hz)
// 2. Automatic 900ms no-reading watchdog per sensor tier before falling back to the next tier or temple mode
// 3. Lightweight 60fps Canvas overlay reticle with circular dwell progress + bottom bar highlight (zero setData spam)
// 4. requireMove() guard on screen changes and confirmation so transitions never cause accidental double-triggers

import {
  anglesToCursor,
  applySoftEdgeFollow,
  clamp,
  cursorToAngles,
  GAZE_CONFIG,
  normalizedQuaternion,
  relativeGazeAngles,
} from './gaze.js';

const FULL_TURN = Math.PI * 2;
const GREEN = '#40ff5e';
const GREEN_RING = 'rgba(64, 255, 94, 0.62)';
const GREEN_DIM = 'rgba(64, 255, 94, 0.30)';

function defaultNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function defaultScheduleFrame(callback, intervalMs = GAZE_CONFIG.frameIntervalMs) {
  return { type: 'timeout', id: setTimeout(() => callback(defaultNow()), intervalMs) };
}

function defaultCancelFrame(handle) {
  if (!handle) return;
  if (handle.type === 'raf' && typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(handle.id);
    return;
  }
  clearTimeout(handle.id);
}

export function neutralSpatialPatch() {
  return {
    gazeActive: false,
    gazeFallback: false,
    gazeSensorKind: '',
    gazeMode: false,
    spatialActive: false,
  };
}

export function drawReticle(ctx, x, y, progress, locked = false) {
  if (!ctx) return;
  ctx.lineWidth = locked ? 1.4 : 1;
  ctx.strokeStyle = locked ? GREEN : GREEN_RING;
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, FULL_TURN);
  ctx.stroke();

  ctx.fillStyle = GREEN;
  ctx.beginPath();
  ctx.arc(x, y, 2.2, 0, FULL_TURN);
  ctx.fill();

  if (progress > 0) {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = GREEN;
    ctx.beginPath();
    ctx.arc(x, y, 12, -Math.PI / 2, -Math.PI / 2 + FULL_TURN * clamp(progress, 0, 1));
    ctx.stroke();
  }
}

export function drawTargetProgress(ctx, box, progress) {
  if (!ctx || !box || progress <= 0) return;
  const clamped = clamp(progress, 0, 1);
  const halfWidth = Math.min(42, box.width * 0.36) * clamped;
  const center = box.x + box.width * 0.5;
  const y = box.y + box.height - 3;

  ctx.lineWidth = 2;
  ctx.strokeStyle = GREEN_DIM;
  ctx.beginPath();
  ctx.moveTo(center - Math.min(42, box.width * 0.36), y);
  ctx.lineTo(center + Math.min(42, box.width * 0.36), y);
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = GREEN;
  ctx.beginPath();
  ctx.moveTo(center - halfWidth, y);
  ctx.lineTo(center + halfWidth, y);
  ctx.stroke();
}

export function hitTestTarget(targets, x, y, hitPaddingPx = GAZE_CONFIG.hitPaddingPx) {
  if (!Array.isArray(targets) || targets.length === 0) return null;
  const pad = Math.max(0, Number(hitPaddingPx) || 0);
  for (let index = targets.length - 1; index >= 0; index -= 1) {
    const target = targets[index];
    if (!target || target.disabled) continue;
    if (
      x >= target.x - pad
      && x <= target.x + target.width + pad
      && y >= target.y - pad
      && y <= target.y + target.height + pad
    ) {
      return target;
    }
  }
  return null;
}

export class GazeAimController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.now = typeof callbacks.now === 'function' ? callbacks.now : defaultNow;
    this.scheduleFrame = typeof callbacks.scheduleFrame === 'function'
      ? callbacks.scheduleFrame
      : defaultScheduleFrame;
    this.cancelFrame = typeof callbacks.cancelFrame === 'function'
      ? callbacks.cancelFrame
      : defaultCancelFrame;
    this.env = callbacks.env || globalThis;

    this.width = Number(callbacks.width) || 480;
    this.height = Number(callbacks.height) || 352;
    this.dwellMs = Number(callbacks.dwellMs) || GAZE_CONFIG.dwellMs;
    this.confirmFrameMs = Number(callbacks.confirmFrameMs) || GAZE_CONFIG.confirmFrameMs;
    this.repeatCooldownMs = Number(callbacks.repeatCooldownMs) || GAZE_CONFIG.repeatCooldownMs;
    this.readingGapMs = Number(callbacks.readingGapMs) || GAZE_CONFIG.readingGapMs;
    this.sensorTimeoutMs = Number(callbacks.sensorTimeoutMs) || GAZE_CONFIG.sensorTimeoutMs;

    this.active = false;
    this.mode = 'idle'; // 'idle' | 'starting' | 'active' | 'fallback'
    this.fallback = false;
    this.sensor = null;
    this.sensorKind = '';
    this.worldPage = null;
    this.sensorStartedAt = 0;
    this.lastReadingAt = null;
    this.gyroAt = null;
    this.basePose = null;
    this.yawOffset = 0;
    this.pitchOffset = 0;
    this.yaw = 0;
    this.pitch = 0;
    this.simulated = false;

    this.context = null;
    this.canvasUnavailable = false;
    this.frameHandle = null;
    this.startedAt = 0;
    this.firstFrame = true;

    this.x = this.width * 0.5;
    this.y = this.height * 0.5;
    this.targetX = this.x;
    this.targetY = this.y;

    this.focusId = '';
    this.focusTarget = null;
    this.focusSince = 0;
    this.latchedId = '';
    this.repeatCooldownUntil = 0;
    this.blockedAt = null;
    this.lastDrawn = null;

    this._onSensorReading = null;
    this._onSensorError = null;
  }

  setViewport(width, height) {
    const nextW = Math.max(1, Math.floor(Number(width) || 480));
    const nextH = Math.max(1, Math.floor(Number(height) || 352));
    if (nextW === this.width && nextH === this.height) return;
    const ratioX = this.width > 0 ? this.x / this.width : 0.5;
    const ratioY = this.height > 0 ? this.y / this.height : 0.5;
    this.width = nextW;
    this.height = nextH;
    this.x = clamp(ratioX * nextW, GAZE_CONFIG.cursorPaddingPx, Math.max(GAZE_CONFIG.cursorPaddingPx, nextW - GAZE_CONFIG.cursorPaddingPx));
    this.y = clamp(ratioY * nextH, GAZE_CONFIG.cursorPaddingPx, Math.max(GAZE_CONFIG.cursorPaddingPx, nextH - GAZE_CONFIG.cursorPaddingPx));
    this.anchorToCursor();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.callbacks.onModeChange?.(mode, this.sensorKind);
  }

  isActive() {
    return this.active && this.mode === 'active' && !this.fallback;
  }

  center() {
    this.x = this.width * 0.5;
    this.y = this.height * 0.5;
    this.anchorToCursor();
  }

  anchorToCursor() {
    this.targetX = this.x;
    this.targetY = this.y;
    const angles = cursorToAngles(this.x, this.y, this.width, this.height);
    this.yaw = angles.yaw;
    this.pitch = angles.pitch;
    this.yawOffset = angles.yaw;
    this.pitchOffset = angles.pitch;
    this.basePose = null;
    this.gyroAt = null;
    this.lastReadingAt = null;
  }

  recenter() {
    this.center();
    this.requireMove();
    if (this.simulated) {
      this.lastReadingAt = this.now();
    }
  }

  requireMove() {
    this.blockedAt = [this.x, this.y];
    this.latchedId = '';
    this.repeatCooldownUntil = 0;
    this.updateFocus(null, this.now());
  }

  clearCanvas() {
    this.lastDrawn = null;
    const ctx = this.context;
    if (!ctx) return;
    try {
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.flush?.();
    } catch {
      // Canvas node may already be detached during hide/unload.
    }
  }

  start(options = {}) {
    this.stop();
    this.active = true;
    this.fallback = false;
    this.canvasUnavailable = false;
    this.firstFrame = true;
    this.simulated = Boolean(options.simulated);
    this.startedAt = this.now();
    this.center();
    this.requireMove();

    if (this.simulated) {
      this.sensorKind = 'simulated';
      this.lastReadingAt = this.startedAt;
      this.setMode('active');
      this.queueNextFrame();
      return true;
    }

    this.setMode('starting');
    this.startSensor('absolute');
    if (this.active && !this.fallback) {
      this.queueNextFrame();
    }
    return !this.fallback;
  }

  stop() {
    this.active = false;
    if (this.frameHandle) {
      this.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.stopSensor();
    this.clearCanvas();
    this.context = null;
    this.focusId = '';
    this.focusTarget = null;
    this.focusSince = 0;
    this.latchedId = '';
    this.repeatCooldownUntil = 0;
    this.blockedAt = null;
    this.simulated = false;
    this.sensorKind = '';
    this.setMode('idle');
  }

  startSensor(kind) {
    if (!this.active) return;
    this.sensorKind = kind;
    let sensor = null;
    try {
      if (kind === 'absolute') {
        const Ctor = this.env?.AbsoluteOrientationSensor;
        if (typeof Ctor === 'function') {
          sensor = new Ctor({ frequency: GAZE_CONFIG.frequency });
        }
      } else if (kind === 'page') {
        const page = this.callbacks.getPage?.();
        if (page && typeof page.enableWorldAwareness === 'function') {
          this.worldPage = page;
          page.enableWorldAwareness();
          sensor = page.orientationSensor || null;
        }
      } else if (kind === 'gyro') {
        const Ctor = this.env?.Gyroscope;
        if (typeof Ctor === 'function') {
          sensor = new Ctor({ frequency: GAZE_CONFIG.frequency });
        }
      }

      if (!sensor || typeof sensor.addEventListener !== 'function') {
        this.sensorFailed(kind);
        return;
      }

      this.sensor = sensor;
      this.sensorStartedAt = this.now();
      this.lastReadingAt = null;
      this.basePose = null;
      this.gyroAt = null;
      this._onSensorReading = () => {
        if (this.sensor === sensor) this.readSensor(sensor, kind);
      };
      this._onSensorError = () => {
        if (this.sensor === sensor) this.sensorFailed(kind);
      };
      sensor.addEventListener('reading', this._onSensorReading);
      sensor.addEventListener('error', this._onSensorError);
      if (kind !== 'page' && typeof sensor.start === 'function') {
        sensor.start();
      }
    } catch {
      this.sensorFailed(kind);
    }
  }

  sensorFailed(kind) {
    this.stopSensor();
    this.anchorToCursor();
    if (!this.active) return;

    if (kind === 'absolute') {
      this.startSensor('page');
      return;
    }
    if (kind === 'page') {
      this.startSensor('gyro');
      return;
    }

    this.fallback = true;
    this.sensorKind = '';
    if (this.frameHandle) {
      this.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.clearCanvas();
    this.setMode('fallback');
    this.callbacks.onFallback?.('方向传感器不可用，已临时降级为镜腿操控。');
  }

  stopSensor() {
    const sensor = this.sensor;
    const worldPage = this.worldPage;
    const onReading = this._onSensorReading;
    const onError = this._onSensorError;
    this.sensor = null;
    this.worldPage = null;
    this._onSensorReading = null;
    this._onSensorError = null;
    try {
      if (sensor) {
        if (onReading && typeof sensor.removeEventListener === 'function') {
          sensor.removeEventListener('reading', onReading);
        }
        if (onError && typeof sensor.removeEventListener === 'function') {
          sensor.removeEventListener('error', onError);
        }
      }
      if (worldPage) {
        worldPage.disableWorldAwareness?.();
      } else {
        sensor?.stop?.();
      }
    } catch {
      // Host runtime may already have stopped the sensor.
    }
  }

  readSensor(sensor, kind) {
    if (!this.active || !sensor) return;
    if (sensor.hasReading === false) return;

    const now = this.now();
    if (kind !== 'gyro') {
      const pose = normalizedQuaternion(sensor.quaternion);
      if (!pose) return;
      if (!this.basePose) {
        this.basePose = pose;
        this.yawOffset = this.yaw;
        this.pitchOffset = this.pitch;
      }
      const relative = relativeGazeAngles(this.basePose, pose);
      if (!relative) return;
      const followed = applySoftEdgeFollow(
        relative.yaw,
        relative.pitch,
        this.yawOffset,
        this.pitchOffset,
      );
      this.yaw = followed.yaw;
      this.pitch = followed.pitch;
      this.yawOffset = followed.yawOffset;
      this.pitchOffset = followed.pitchOffset;
    } else {
      const gx = Number(sensor.x);
      const gy = Number(sensor.y);
      const gz = Number(sensor.z);
      if (![gx, gy, gz].every(Number.isFinite)) return;
      const gap = this.gyroAt === null ? 0 : now - this.gyroAt;
      const elapsed = gap > 0 && gap <= this.readingGapMs ? Math.min(gap / 1000, 0.05) : 0;
      this.gyroAt = now;
      this.yaw = clamp(
        this.yaw - gy * elapsed,
        -GAZE_CONFIG.gyroMaxYawRad,
        GAZE_CONFIG.gyroMaxYawRad,
      );
      this.pitch = clamp(
        this.pitch + gx * elapsed,
        -GAZE_CONFIG.gyroMaxPitchRad,
        GAZE_CONFIG.gyroMaxPitchRad,
      );
    }

    this.lastReadingAt = now;
    const mapped = anglesToCursor(this.yaw, this.pitch, this.width, this.height);
    this.targetX = mapped.x;
    this.targetY = mapped.y;

    if (this.mode !== 'active') {
      this.setMode('active');
    }
  }

  // Used by browser hardware preview to drive the exact same reticle & dwell state machine.
  setSimulatedCursor(x, y, now = this.now()) {
    if (!this.active || this.fallback) return;
    const pad = GAZE_CONFIG.cursorPaddingPx;
    this.targetX = clamp(Number(x) || this.width * 0.5, pad, Math.max(pad, this.width - pad));
    this.targetY = clamp(Number(y) || this.height * 0.5, pad, Math.max(pad, this.height - pad));
    const angles = cursorToAngles(this.targetX, this.targetY, this.width, this.height);
    this.yaw = angles.yaw;
    this.pitch = angles.pitch;
    this.lastReadingAt = now;
    if (this.mode !== 'active') {
      this.setMode('active');
    }
  }

  setSimulatedAngles(yawRad, pitchRad, now = this.now()) {
    if (!this.active || this.fallback) return;
    this.yaw = clamp(Number(yawRad) || 0, -GAZE_CONFIG.gyroMaxYawRad, GAZE_CONFIG.gyroMaxYawRad);
    this.pitch = clamp(Number(pitchRad) || 0, -GAZE_CONFIG.gyroMaxPitchRad, GAZE_CONFIG.gyroMaxPitchRad);
    const mapped = anglesToCursor(this.yaw, this.pitch, this.width, this.height);
    this.targetX = mapped.x;
    this.targetY = mapped.y;
    this.lastReadingAt = now;
    if (this.mode !== 'active') {
      this.setMode('active');
    }
  }

  updateFocus(target, now) {
    const nextId = target ? target.id : '';
    if (nextId === this.focusId) {
      this.focusTarget = target || null;
      return;
    }
    this.focusId = nextId;
    this.focusTarget = target || null;
    this.focusSince = nextId ? now : 0;
    this.latchedId = '';
    this.repeatCooldownUntil = 0;
    this.callbacks.onFocusChange?.(nextId, target || null);
  }

  queueNextFrame() {
    if (!this.active || this.fallback || this.canvasUnavailable) return;
    if (this.frameHandle) {
      this.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.frameHandle = this.scheduleFrame(() => {
      this.frameHandle = null;
      this.step();
    });
  }

  step(now = this.now()) {
    if (!this.active) return;

    // Watchdog: if current sensor tier delivers no reading within 900ms, fall back to next tier.
    if (!this.simulated && this.sensor) {
      const lastActivity = this.lastReadingAt ?? this.sensorStartedAt;
      if (now - lastActivity > this.sensorTimeoutMs) {
        this.sensorFailed(this.sensorKind);
        if (!this.active || this.fallback) return;
      }
    }

    if (!this.context && typeof this.callbacks.createCanvas === 'function') {
      try {
        this.context = this.callbacks.createCanvas() || null;
      } catch {
        // Canvas may not be mounted on the first frame yet.
      }
    }

    const ctx = this.context;
    if (!ctx && !this.fallback && now - this.startedAt >= this.sensorTimeoutMs) {
      this.canvasUnavailable = true;
      this.fallback = true;
      this.stopSensor();
      this.setMode('fallback');
      this.callbacks.onFallback?.('视线准星图层不可用，已临时降级为镜腿操控。');
      return;
    }

    const interactive = this.callbacks.isInteractive ? Boolean(this.callbacks.isInteractive()) : true;
    const pad = GAZE_CONFIG.cursorPaddingPx;

    if (!this.firstFrame) {
      const clampedX = clamp(this.targetX, pad, Math.max(pad, this.width - pad));
      const clampedY = clamp(this.targetY, pad, Math.max(pad, this.height - pad));
      this.x += clamp((clampedX - this.x) * GAZE_CONFIG.cursorSmoothing, -GAZE_CONFIG.maxCursorStepPx, GAZE_CONFIG.maxCursorStepPx);
      this.y += clamp((clampedY - this.y) * GAZE_CONFIG.cursorSmoothing, -GAZE_CONFIG.maxCursorStepPx, GAZE_CONFIG.maxCursorStepPx);
    }
    this.firstFrame = false;

    if (
      this.blockedAt
      && Math.hypot(this.x - this.blockedAt[0], this.y - this.blockedAt[1]) >= GAZE_CONFIG.moveUnlockPx
    ) {
      this.blockedAt = null;
    }

    const fresh = this.simulated
      ? this.lastReadingAt !== null
      : (this.lastReadingAt !== null && now - this.lastReadingAt <= this.readingGapMs);

    const targets = interactive && fresh && !this.blockedAt
      ? (this.callbacks.getTargets?.() || [])
      : [];
    const hit = hitTestTarget(targets, this.x, this.y);
    this.updateFocus(hit, now);

    let progress = 0;
    if (hit && this.focusId === hit.id) {
      if (this.latchedId === hit.id) {
        progress = 0;
      } else if (this.repeatCooldownUntil && now < this.repeatCooldownUntil) {
        progress = 0;
      } else {
        if (this.repeatCooldownUntil && now >= this.repeatCooldownUntil) {
          this.repeatCooldownUntil = 0;
          this.focusSince = now;
        }
        const held = Math.max(0, now - this.focusSince);
        progress = clamp(held / this.dwellMs, 0, 1);

        if (held >= this.dwellMs + this.confirmFrameMs) {
          if (hit.repeatable) {
            this.repeatCooldownUntil = now + this.repeatCooldownMs;
            this.focusSince = this.repeatCooldownUntil;
            progress = 0;
            const confirmed = this.callbacks.onConfirm?.(hit.id, hit);
            if (confirmed === false) {
              this.latchedId = hit.id;
            }
          } else {
            this.latchedId = hit.id;
            progress = 1;
            this.callbacks.onConfirm?.(hit.id, hit);
          }
        }
      }
    }

    const shouldDraw = Boolean(ctx && interactive && !this.fallback && this.mode === 'active');
    if (ctx) {
      const prev = this.lastDrawn;
      const locked = Boolean(hit);
      const hitId = hit ? hit.id : '';
      const unchanged = prev
        && prev.visible === shouldDraw
        && (!shouldDraw || (
          Math.abs(this.x - prev.x) < 0.65
          && Math.abs(this.y - prev.y) < 0.65
          && Math.abs(progress - prev.progress) < 0.018
          && locked === prev.locked
          && hitId === prev.hitId
        ));

      if (!unchanged) {
        if (prev && prev.visible) {
          // Clear only previous reticle + previous progress bar regions to minimize software fill bandwidth.
          const rx = Math.max(0, Math.floor(prev.x - 18));
          const ry = Math.max(0, Math.floor(prev.y - 18));
          ctx.clearRect(rx, ry, 36, 36);
          if (prev.barBox) {
            ctx.clearRect(
              Math.max(0, Math.floor(prev.barBox.x - 2)),
              Math.max(0, Math.floor(prev.barBox.y + prev.barBox.height - 8)),
              Math.ceil(prev.barBox.width + 4),
              10,
            );
          }
        } else {
          ctx.clearRect(0, 0, this.width, this.height);
        }

        if (shouldDraw) {
          if (hit && progress > 0) {
            drawTargetProgress(ctx, hit, progress);
          }
          drawReticle(ctx, this.x, this.y, progress, locked);
          this.lastDrawn = {
            visible: true,
            x: this.x,
            y: this.y,
            progress,
            locked,
            hitId,
            barBox: hit && progress > 0 ? { x: hit.x, y: hit.y, width: hit.width, height: hit.height } : null,
          };
        } else {
          this.lastDrawn = { visible: false };
        }
        ctx.flush?.();
      }
    }

    if (this.active && !this.fallback && !this.canvasUnavailable) {
      this.queueNextFrame();
    }
  }
}

export { GazeAimController as SpatialSensorController };
