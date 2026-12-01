// Core 3DoF Quaternion Aim Math for Rokid Glasses Gaze Control
// Mirrors the proven Rokid real-device pose math from Karaoke/utils/songChoice.js
// and adds gentle edge-follow clamping so users never lose the reticle after turning.

export const GAZE_CONFIG = Object.freeze({
  frequency: 30,
  frameIntervalMs: 33,
  dwellMs: 1200,
  confirmFrameMs: 80,
  repeatCooldownMs: 180,
  repeatMinCooldownMs: 140,
  repeatMinDwellMs: 680,
  repeatRampSteps: 5,
  transitionDelayMs: 500,
  readingGapMs: 360,
  sensorTimeoutMs: 900,
  maxCursorStepPx: 22,
  cursorSmoothing: 0.40,
  yawSpanRad: 0.65,
  pitchSpanRad: 0.50,
  gyroMaxYawRad: 0.52,
  gyroMaxPitchRad: 0.44,
  moveUnlockPx: 14,
  cursorPaddingPx: 13,
  hitPaddingPx: 3,
  smoothing: 0.40,
  jitterDeadbandDegrees: 0.35,
  spatialUpdateMilliseconds: 33,
});

// Progressive acceleration curve for continuously repeatable gaze buttons (build/repair/±10/trade):
// Starts at the normal button dwell duration (repeatCount === 0) and smoothly accelerates over
// repeatRampSteps consecutive triggers until reaching a gently faster capped cruise speed.
export function computeRepeatTiming(repeatCount = 0, options = {}) {
  const baseDwell = Math.max(100, Number(options.dwellMs) || GAZE_CONFIG.dwellMs);
  const count = Math.max(0, Math.floor(Number(repeatCount) || 0));
  if (count === 0) {
    return {
      dwellMs: baseDwell,
      cooldownMs: 0,
    };
  }
  const minDwell = clamp(
    Number(options.repeatMinDwellMs) || GAZE_CONFIG.repeatMinDwellMs,
    100,
    baseDwell,
  );
  const maxCooldown = Math.max(
    0,
    options.repeatCooldownMs !== undefined
      ? Number(options.repeatCooldownMs)
      : GAZE_CONFIG.repeatCooldownMs,
  );
  const minCooldown = clamp(
    options.repeatMinCooldownMs !== undefined
      ? Number(options.repeatMinCooldownMs)
      : GAZE_CONFIG.repeatMinCooldownMs,
    0,
    maxCooldown,
  );
  const steps = Math.max(1, Math.round(Number(options.repeatRampSteps) || GAZE_CONFIG.repeatRampSteps));
  const progress = clamp(count / steps, 0, 1);
  const cooldownMs = Math.round(maxCooldown - (maxCooldown - minCooldown) * progress);
  const targetMinTotal = Math.min(baseDwell, minDwell + minCooldown);
  const targetTotal = Math.round(baseDwell - (baseDwell - targetMinTotal) * progress);
  const dwellMs = clamp(targetTotal - cooldownMs, minDwell, baseDwell);
  return {
    dwellMs,
    cooldownMs,
  };
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function normalizedQuaternion(value) {
  if (!value || value.length < 4) return null;
  const quaternion = [
    Number(value[0]),
    Number(value[1]),
    Number(value[2]),
    Number(value[3]),
  ];
  if (!quaternion.every(Number.isFinite)) return null;
  const length = Math.hypot(...quaternion);
  if (length < 1e-9) return null;
  return quaternion.map((component) => component / length);
}

function multiplyQuaternion(left, right) {
  const [lx, ly, lz, lw] = left;
  const [rx, ry, rz, rw] = right;
  return [
    lw * rx + lx * rw + ly * rz - lz * ry,
    lw * ry - lx * rz + ly * rw + lz * rx,
    lw * rz + lx * ry - ly * rx + lz * rw,
    lw * rw - lx * rx - ly * ry - lz * rz,
  ];
}

// Rotate the screen's forward axis (-Z) by the pose relative to the centered pose.
// Positive yaw = head turned right; positive pitch = head pitched up.
export function relativeGazeAngles(referenceQuaternion, currentQuaternion) {
  const reference = normalizedQuaternion(referenceQuaternion);
  const current = normalizedQuaternion(currentQuaternion);
  if (!reference || !current) return null;

  const [a, b, c, d] = reference;
  const [x, y, z, w] = current;
  let rx = d * x - a * w - b * z + c * y;
  let ry = d * y + a * z - b * w - c * x;
  let rz = d * z - a * y + b * x - c * w;
  let rw = d * w + a * x + b * y + c * z;
  const len = Math.hypot(rx, ry, rz, rw);
  if (len < 1e-9) return null;
  rx /= len;
  ry /= len;
  rz /= len;
  rw /= len;
  if (rw < 0) {
    rx = -rx;
    ry = -ry;
    rz = -rz;
    rw = -rw;
  }

  const forwardX = -2 * (rx * rz + rw * ry);
  const forwardY = -2 * (ry * rz - rw * rx);
  const forwardZ = -1 + 2 * (rx * rx + ry * ry);
  return {
    yaw: Math.atan2(forwardX, -forwardZ),
    pitch: Math.atan2(forwardY, Math.hypot(forwardX, forwardZ)),
  };
}

export function referenceQuaternionForAngles(currentQuaternion, targetYaw, targetPitch) {
  const current = normalizedQuaternion(currentQuaternion);
  if (!current) return null;
  const yaw = Number.isFinite(targetYaw) ? targetYaw : 0;
  const pitch = Number.isFinite(targetPitch) ? targetPitch : 0;
  // qDesired = rotY(-yaw) * rotX(+pitch); qDesired^-1 = rotX(-pitch) * rotY(+yaw)
  const qInvPitch = [Math.sin(-pitch * 0.5), 0, 0, Math.cos(-pitch * 0.5)];
  const qInvYaw = [0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5)];
  const invDesired = multiplyQuaternion(qInvPitch, qInvYaw);
  return normalizedQuaternion(multiplyQuaternion(current, invDesired));
}

export function smoothGazeAngles(previous, next, alpha = GAZE_CONFIG.smoothing) {
  if (!next) return previous || null;
  if (!previous) return { yaw: next.yaw, pitch: next.pitch };
  const amount = clamp(Number(alpha) || GAZE_CONFIG.smoothing, 0.01, 1);
  return {
    yaw: previous.yaw + (next.yaw - previous.yaw) * amount,
    pitch: previous.pitch + (next.pitch - previous.pitch) * amount,
  };
}

export function anglesToCursor(yawRad, pitchRad, width, height, config = GAZE_CONFIG) {
  const safeW = Math.max(1, Number(width) || 480);
  const safeH = Math.max(1, Number(height) || 352);
  const pad = Math.min(config.cursorPaddingPx, Math.floor(Math.min(safeW, safeH) / 4));
  const rawX = safeW * (0.5 + (Number(yawRad) || 0) / config.yawSpanRad);
  const rawY = safeH * (0.5 - (Number(pitchRad) || 0) / config.pitchSpanRad);
  return {
    x: clamp(rawX, pad, Math.max(pad, safeW - pad)),
    y: clamp(rawY, pad, Math.max(pad, safeH - pad)),
    rawX,
    rawY,
  };
}

export function cursorToAngles(x, y, width, height, config = GAZE_CONFIG) {
  const safeW = Math.max(1, Number(width) || 480);
  const safeH = Math.max(1, Number(height) || 352);
  return {
    yaw: ((Number(x) || safeW / 2) / safeW - 0.5) * config.yawSpanRad,
    pitch: (0.5 - (Number(y) || safeH / 2) / safeH) * config.pitchSpanRad,
  };
}

// Keep gaze offset softly clamped near viewport borders so looking away and returning
// immediately moves the reticle back without dead-zone travel.
export function applySoftEdgeFollow(
  rawYaw,
  rawPitch,
  yawOffset,
  pitchOffset,
  maxYawRad = GAZE_CONFIG.yawSpanRad * 0.55,
  maxPitchRad = GAZE_CONFIG.pitchSpanRad * 0.55,
) {
  let nextYawOffset = Number(yawOffset) || 0;
  let nextPitchOffset = Number(pitchOffset) || 0;
  let yaw = nextYawOffset + (Number(rawYaw) || 0);
  let pitch = nextPitchOffset + (Number(rawPitch) || 0);

  if (yaw > maxYawRad) {
    nextYawOffset -= yaw - maxYawRad;
    yaw = maxYawRad;
  } else if (yaw < -maxYawRad) {
    nextYawOffset -= yaw + maxYawRad;
    yaw = -maxYawRad;
  }

  if (pitch > maxPitchRad) {
    nextPitchOffset -= pitch - maxPitchRad;
    pitch = maxPitchRad;
  } else if (pitch < -maxPitchRad) {
    nextPitchOffset -= pitch + maxPitchRad;
    pitch = -maxPitchRad;
  }

  return {
    yaw,
    pitch,
    yawOffset: nextYawOffset,
    pitchOffset: nextPitchOffset,
  };
}
