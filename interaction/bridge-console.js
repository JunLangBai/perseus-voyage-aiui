// Pseudo-3D Orbital Holodeck Bridge Console Renderer & Controller for Rokid AIUI Monochrome-Green Glasses
// Architecture inspired by diegetic sci-fi starship bridges (orbital astrolabe projector + dual-axis canted wing decks
// + overhead canopy switch pods + volumetric dual-plane glass parallax + dynamic flight-deck heading tape & pitch ladders):
// - Central elevated octagonal astrolabe (中枢星盘) floats over a 3D tilted orbital projector table with a live
//   3D wireframe Perseus star-globe and 10-planet orbital status ring.
// - Lower-left & lower-right swept wing consoles (左舷总览 / 右舷舰队) sit closer in Z-depth, angled inward (yaw)
//   and tilted upward like physical angled helm glass desks (pitch), with rear holographic backplane parallax and
//   vertical orbital drop-tethers.
// - Overhead left & right canopy pods (系统菜单 / 语音指令或航行详情) mount along the upper cockpit arch pitched
//   downward toward the commander.
// - Turning head smoothly orbits the 3D cockpit camera; dwelling 800ms on any station unfolds it forward into the
//   fixed forward-facing workspace panel (260ms) and collapses back onto its orbital tether on return (240ms).
// - Uses ONLY verified AIUI CanvasRenderingContext2D primitives (zero CSS 3D, zero shadowBlur, zero idle flushes,
//   precomputed 3D meshes, single-pass color tables, batched strokes/fills, and drift-compensated frame pacing).

import { BRIDGE_CONFIG, degToRad } from './bridge-spatial.js';

const FULL_TURN = Math.PI * 2;
const FOCUS_Z_BOOST = 0.14;
const DECK_Y = -0.88;
const DECK_Z = -3.48;

export const CONSOLE_CONFIG = Object.freeze({
  frameIntervalMs: 33,
  transitionFrameIntervalMs: 24,
  mountRetryMs: 16,
  dwellMs: BRIDGE_CONFIG.dwellMs,
  confirmFrameMs: 60,
  expandMs: BRIDGE_CONFIG.expandMs,
  collapseMs: BRIDGE_CONFIG.collapseMs,
  transitionDelayMs: BRIDGE_CONFIG.transitionDelayMs,
  yawGain: 1.12,
  pitchGain: 1.08,
  maxYawRad: degToRad(25),
  maxPitchRad: degToRad(16),
  cameraSmoothing: 0.30,
  templeCameraSmoothing: 0.24,
  gazeDeadbandRad: 0.0032,
  unlockAngleRad: degToRad(2.2),
  hitPaddingPx: 6,
});

const GAZE_DWELL_BADGE = `[视线 · ${(CONSOLE_CONFIG.dwellMs / 1000).toFixed(1)}s]`;

// Precomputed monochrome-green & merged occlusion-glass color tables (zero per-frame rgba() string allocations).
const GREEN_RGBA = Object.freeze(
  Array.from({ length: 101 }, (_, i) => `rgba(64, 255, 94, ${(i / 100).toFixed(2)})`),
);
const BLACK_RGBA = Object.freeze(
  Array.from({ length: 101 }, (_, i) => `rgba(0, 0, 0, ${(i / 100).toFixed(2)})`),
);

// Mathematically exact single-pass source-over blend of black occlusion (0.86 * a) + green glass tint (tint * a),
// halving full-polygon software raster fills across all floating holographic cards.
function buildMergedCardFillTable(tintFactor) {
  return Object.freeze(
    Array.from({ length: 101 }, (_, i) => {
      const a = i / 100;
      const a1 = 0.86 * a;
      const a2 = tintFactor * a;
      const aOut = a2 + a1 * (1 - a2);
      if (aOut <= 0.001) return 'rgba(0, 0, 0, 0.00)';
      const ratio = a2 / aOut;
      const r = Math.round(64 * ratio);
      const g = Math.round(255 * ratio);
      const b = Math.round(94 * ratio);
      return `rgba(${r}, ${g}, ${b}, ${aOut.toFixed(2)})`;
    }),
  );
}

const CARD_FILL_04 = buildMergedCardFillTable(0.04);
const CARD_FILL_05 = buildMergedCardFillTable(0.05);
const CARD_FILL_12 = buildMergedCardFillTable(0.12);

const DASH_SOLID = Object.freeze([]);
const DASH_RING = Object.freeze([6, 5]);
const DASH_CONE = Object.freeze([3, 4]);
const DASH_TETHER = Object.freeze([3, 3]);
const DASH_STRUT = Object.freeze([2, 3]);
const DASH_DAMAGE = Object.freeze([2, 2]);

function alphaIdx(alpha) {
  if (alpha <= 0) return 0;
  if (alpha >= 1) return 100;
  return Math.round(alpha * 100);
}

function greenAlpha(alpha) {
  return GREEN_RGBA[alphaIdx(alpha)];
}

function blackAlpha(alpha) {
  return BLACK_RGBA[alphaIdx(alpha)];
}

function computeAimAngles(cx, cy, cz) {
  const depth = Math.max(0.1, -cz);
  const aimYaw = Math.atan2(cx, depth);
  const aimPitch = Math.atan2(cy, Math.hypot(cx, depth));
  return { aimYaw, aimPitch };
}

function createSlot(spec) {
  const { aimYaw, aimPitch } = computeAimAngles(spec.cx, spec.cy, spec.cz);
  return Object.freeze({
    ...spec,
    aimYaw,
    aimPitch,
  });
}

// 3D layout geometry for the V-Wing Orbital Holodeck + Overhead Canopy Pods:
// - Center elevated octagonal astrolabe hovers above the central orbital projector table.
// - Left/Right swept wing consoles sit closer (-3.14 vs -3.62), lower (-0.34), angled inward AND pitched upward (+16°).
// - Menu / Secondary canopy pods sit overhead (+0.58) pitched downward (-14°) along the upper cockpit arch.
export const CONSOLE_SLOTS = Object.freeze([
  createSlot({
    id: 'bridge-hub-left',
    zone: 'bridge-left',
    kind: 'panel',
    shape: 'wing-left',
    ordinal: '01',
    code: 'PORT',
    title: '左舷总览',
    cx: -1.08,
    cy: -0.34,
    cz: -3.14,
    w: 0.96,
    h: 0.72,
    panelYaw: degToRad(28),
    panelPitch: degToRad(16),
    depthThickness: 0.14,
  }),
  createSlot({
    id: 'bridge-hub-center',
    zone: 'bridge-center',
    kind: 'panel',
    shape: 'octagon',
    ordinal: '02',
    code: 'CORE',
    title: '中枢星盘',
    cx: 0,
    cy: 0.10,
    cz: -3.62,
    w: 1.12,
    h: 0.92,
    panelYaw: 0,
    panelPitch: 0,
    depthThickness: 0.16,
  }),
  createSlot({
    id: 'bridge-hub-right',
    zone: 'bridge-right',
    kind: 'panel',
    shape: 'wing-right',
    ordinal: '03',
    code: 'STBD',
    title: '右舷舰队',
    cx: 1.08,
    cy: -0.34,
    cz: -3.14,
    w: 0.96,
    h: 0.72,
    panelYaw: degToRad(-28),
    panelPitch: degToRad(16),
    depthThickness: 0.14,
  }),
  createSlot({
    id: 'bridge-hub-menu',
    zone: 'menu',
    kind: 'dock',
    shape: 'canopy-left',
    ordinal: 'M',
    code: 'SYS',
    title: '系统菜单',
    cx: -1.02,
    cy: 0.59,
    cz: -3.32,
    w: 0.84,
    h: 0.38,
    panelYaw: degToRad(24),
    panelPitch: degToRad(-14),
    depthThickness: 0.08,
  }),
  createSlot({
    id: 'bridge-hub-secondary',
    zone: 'secondary',
    kind: 'dock',
    shape: 'canopy-right',
    ordinal: 'V',
    code: 'COM',
    title: '语音指令',
    cx: 1.02,
    cy: 0.59,
    cz: -3.32,
    w: 0.84,
    h: 0.38,
    panelYaw: degToRad(-24),
    panelPitch: degToRad(-14),
    depthThickness: 0.08,
  }),
]);

// Deterministic far-field 3D celestial stars pre-bucketed into 2 brightness tiers for batched fills.
const PARALLAX_STARS = Object.freeze([
  [-4.8, 2.3, -9.8, 0.28],
  [-3.4, -1.6, -10.5, 0.22],
  [-2.1, 3.1, -11.2, 0.26],
  [-1.2, -2.5, -9.4, 0.20],
  [0.6, 2.9, -10.8, 0.30],
  [1.9, -2.2, -10.1, 0.22],
  [3.3, 2.4, -9.6, 0.28],
  [4.7, -1.3, -10.4, 0.24],
  [-5.2, 0.4, -11.0, 0.20],
  [5.1, 0.7, -11.3, 0.22],
  [-2.9, 1.1, -12.0, 0.18],
  [2.6, 1.4, -11.8, 0.20],
  [-0.5, 1.9, -12.4, 0.24],
  [0.9, -1.4, -11.6, 0.18],
  [-4.0, -2.9, -10.9, 0.22],
  [4.1, -2.7, -10.6, 0.20],
]);

const PARALLAX_STARS_DIM = Object.freeze(PARALLAX_STARS.filter((s) => s[3] < 0.25));
const PARALLAX_STARS_BRIGHT = Object.freeze(PARALLAX_STARS.filter((s) => s[3] >= 0.25));

// Local 2D polygonal profiles (u in [-0.5, 0.5], v in [-0.5, 0.5], +v is UP in 3D space).
const SHAPE_VERTICES = Object.freeze({
  octagon: Object.freeze([
    [-0.36, 0.5],
    [0.36, 0.5],
    [0.5, 0.33],
    [0.5, -0.33],
    [0.36, -0.5],
    [-0.36, -0.5],
    [-0.5, -0.33],
    [-0.5, 0.33],
  ]),
  'wing-left': Object.freeze([
    [-0.5, 0.5],
    [0.36, 0.5],
    [0.5, 0.30],
    [0.5, -0.5],
    [-0.34, -0.5],
    [-0.5, -0.26],
  ]),
  'wing-right': Object.freeze([
    [-0.36, 0.5],
    [0.5, 0.5],
    [0.5, -0.26],
    [0.34, -0.5],
    [-0.5, -0.5],
    [-0.5, 0.30],
  ]),
  'canopy-left': Object.freeze([
    [-0.40, 0.5],
    [0.5, 0.5],
    [0.5, -0.18],
    [0.36, -0.5],
    [-0.5, -0.5],
    [-0.5, 0.22],
  ]),
  'canopy-right': Object.freeze([
    [-0.5, 0.5],
    [0.40, 0.5],
    [0.5, 0.22],
    [0.5, -0.5],
    [-0.36, -0.5],
    [-0.5, -0.18],
  ]),
});

const RECT_CORNERS_LOCAL = Object.freeze([
  [-0.5, 0.5],  // TL
  [0.5, 0.5],   // TR
  [0.5, -0.5],  // BR
  [-0.5, -0.5], // BL
]);

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function easeOutCubic(t) {
  const x = clamp(t, 0, 1);
  return 1 - (1 - x) ** 3;
}

function defaultNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function defaultScheduleFrame(callback, intervalMs = CONSOLE_CONFIG.frameIntervalMs) {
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

function setDash(ctx, pattern, key, dashState) {
  if (dashState && dashState.key === key) return;
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(pattern);
  }
  if (dashState) {
    dashState.key = key;
  }
}

export function computeConsoleMetrics(width, height) {
  const w = Math.max(220, Number(width) || 456);
  const h = Math.max(180, Number(height) || 316);
  const isPortrait = h > w * 1.1;
  const focal = isPortrait ? w * 0.80 : Math.min(w * 0.88, h * 1.24);
  const cx = w * 0.5;
  const cy = h * 0.50;
  return { width: w, height: h, focal, cx, cy, isPortrait };
}

function createCameraBasis(camYaw, camPitch, metrics) {
  return {
    camYaw,
    camPitch,
    cosY: Math.cos(camYaw),
    sinY: Math.sin(camYaw),
    cosP: Math.cos(camPitch),
    sinP: Math.sin(camPitch),
    focal: metrics.focal,
    cx: metrics.cx,
    cy: metrics.cy,
    width: metrics.width,
    height: metrics.height,
  };
}

// Fast zero-allocation 3D projection into a caller-supplied scratch object.
function projectInto(wx, wy, wz, cam, out) {
  const x1 = wx * cam.cosY + wz * cam.sinY;
  const z1 = -wx * cam.sinY + wz * cam.cosY;
  const y2 = wy * cam.cosP + z1 * cam.sinP;
  const z2 = -wy * cam.sinP + z1 * cam.cosP;
  const depth = -z2;
  if (depth <= 0.25) return false;
  const scale = cam.focal / depth;
  out.x = cam.cx + x1 * scale;
  out.y = cam.cy - y2 * scale;
  out.depth = depth;
  out.scale = scale;
  return true;
}

function projectPointWithCam(wx, wy, wz, cam) {
  const x1 = wx * cam.cosY + wz * cam.sinY;
  const z1 = -wx * cam.sinY + wz * cam.cosY;
  const y2 = wy * cam.cosP + z1 * cam.sinP;
  const z2 = -wy * cam.sinP + z1 * cam.cosP;
  const depth = -z2;
  if (depth <= 0.25) return null;
  const scale = cam.focal / depth;
  return {
    x: cam.cx + x1 * scale,
    y: cam.cy - y2 * scale,
    depth,
    scale,
  };
}

// Project a 3D world point (right-handed: +X right, +Y up, -Z forward) into 2D canvas coordinates.
// Positive camYaw = head turned right (world shifts left); positive camPitch = head pitched up (world shifts down).
export function projectPoint3D(wx, wy, wz, camYaw, camPitch, metrics) {
  const cosY = Math.cos(camYaw);
  const sinY = Math.sin(camYaw);
  const x1 = wx * cosY + wz * sinY;
  const z1 = -wx * sinY + wz * cosY;

  const cosP = Math.cos(camPitch);
  const sinP = Math.sin(camPitch);
  const y2 = wy * cosP + z1 * sinP;
  const z2 = -wy * sinP + z1 * cosP;

  const depth = -z2;
  if (depth <= 0.25) return null;
  const scale = metrics.focal / depth;
  return {
    x: metrics.cx + x1 * scale,
    y: metrics.cy - y2 * scale,
    depth,
    scale,
  };
}

// Transform a slot-local point (u in [-0.5, 0.5], v in [-0.5, 0.5], zLocal along surface normal) into 3D world space.
// Orthonormal local basis: local pitch around X first, then local yaw around Y.
export function getSlotLocalPoint3D(slot, u, v, zBoost = 0, zLocal = 0) {
  const lx = u * slot.w;
  const ly = v * slot.h;
  const lz = zLocal;

  const pitch = Number(slot.panelPitch) || 0;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const y1 = ly * cosP + lz * sinP;
  const z1 = -ly * sinP + lz * cosP;

  const yaw = Number(slot.panelYaw) || 0;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const x2 = lx * cosY + z1 * sinY;
  const z2 = -lx * sinY + z1 * cosY;

  return {
    x: slot.cx + x2,
    y: slot.cy + y1,
    z: slot.cz + z2 + zBoost,
  };
}

// Precompute all static 3D world coordinates for every slot & holodeck mesh ONCE at module load.
function buildSlotMesh3D(slot, zBoost) {
  const verts = SHAPE_VERTICES[slot.shape] || RECT_CORNERS_LOCAL;
  const thickness = Number(slot.depthThickness) || 0;
  return Object.freeze({
    corners: Object.freeze(RECT_CORNERS_LOCAL.map(([u, v]) => getSlotLocalPoint3D(slot, u, v, zBoost, 0))),
    center: Object.freeze(getSlotLocalPoint3D(slot, 0, 0, zBoost, 0)),
    poly: Object.freeze(verts.map(([u, v]) => getSlotLocalPoint3D(slot, u, v, zBoost, 0))),
    backPoly: thickness > 0
      ? Object.freeze(verts.map(([u, v]) => getSlotLocalPoint3D(slot, u, v, zBoost, -thickness)))
      : null,
  });
}

const SLOT_MESH_CACHE = new Map();
for (let i = 0; i < CONSOLE_SLOTS.length; i += 1) {
  const slot = CONSOLE_SLOTS[i];
  SLOT_MESH_CACHE.set(slot.id, Object.freeze({
    rest: buildSlotMesh3D(slot, 0),
    focus: buildSlotMesh3D(slot, FOCUS_Z_BOOST),
  }));
}

function buildRingXZ(radius, segments) {
  const coords = new Float32Array((segments + 1) * 2);
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * FULL_TURN;
    coords[i * 2] = Math.cos(a) * radius;
    coords[i * 2 + 1] = DECK_Z + Math.sin(a) * radius;
  }
  return coords;
}

const PRECOMPUTED_DECK_RINGS = Object.freeze([
  Object.freeze({ coords: buildRingXZ(0.22, 16), alpha: 0.48, width: 1.2, dash: DASH_SOLID, dashKey: 'solid' }),
  Object.freeze({ coords: buildRingXZ(0.56, 24), alpha: 0.36, width: 1.2, dash: DASH_SOLID, dashKey: 'solid' }),
  Object.freeze({ coords: buildRingXZ(1.22, 32), alpha: 0.24, width: 1, dash: DASH_RING, dashKey: '6,5' }),
  Object.freeze({ coords: buildRingXZ(1.98, 36), alpha: 0.16, width: 1, dash: DASH_SOLID, dashKey: 'solid' }),
]);

const PRECOMPUTED_SPOKES = (() => {
  const arr = new Float32Array(8 * 4);
  for (let i = 0; i < 8; i += 1) {
    const ang = (i / 8) * FULL_TURN;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    arr[i * 4] = c * 0.56;
    arr[i * 4 + 1] = DECK_Z + s * 0.56;
    arr[i * 4 + 2] = c * 1.98;
    arr[i * 4 + 3] = DECK_Z + s * 1.98;
  }
  return arr;
})();

const PRECOMPUTED_BEARING_TICKS = (() => {
  const arr = new Float32Array(12 * 4);
  for (let i = 0; i < 12; i += 1) {
    const ang = (i / 12) * FULL_TURN;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    arr[i * 4] = c * 1.92;
    arr[i * 4 + 1] = DECK_Z + s * 1.92;
    arr[i * 4 + 2] = c * 2.06;
    arr[i * 4 + 3] = DECK_Z + s * 2.06;
  }
  return arr;
})();

const FOOTPRINT_SEGMENTS = 14;
const PRECOMPUTED_FOOTPRINT_UNIT = (() => {
  const arr = new Float32Array((FOOTPRINT_SEGMENTS + 1) * 2);
  for (let i = 0; i <= FOOTPRINT_SEGMENTS; i += 1) {
    const a = (i / FOOTPRINT_SEGMENTS) * FULL_TURN;
    arr[i * 2] = Math.cos(a);
    arr[i * 2 + 1] = Math.sin(a);
  }
  return arr;
})();

const CANOPY_ARCH_SEGMENTS = 24;
const PRECOMPUTED_CANOPY_ARCH = (() => {
  const arr = new Float32Array((CANOPY_ARCH_SEGMENTS + 1) * 3);
  for (let i = 0; i <= CANOPY_ARCH_SEGMENTS; i += 1) {
    const t = lerp(-3.4, 3.4, i / CANOPY_ARCH_SEGMENTS);
    arr[i * 3] = t;
    arr[i * 3 + 1] = 0.96 - 0.032 * t * t;
    arr[i * 3 + 2] = -3.32 + 0.055 * t * t;
  }
  return arr;
})();

const CORE_CONE_BASES = Object.freeze([
  Object.freeze({ x: -0.44, y: DECK_Y, z: DECK_Z - 0.10 }),
  Object.freeze({ x: 0.44, y: DECK_Y, z: DECK_Z - 0.10 }),
  Object.freeze({ x: 0, y: DECK_Y, z: DECK_Z + 0.44 }),
]);

const CORE_SLOT = CONSOLE_SLOTS.find((s) => s.id === 'bridge-hub-center');
const CORE_CONE_TARGETS = Object.freeze({
  rest: Object.freeze([
    getSlotLocalPoint3D(CORE_SLOT, -0.36, -0.5, 0, 0),
    getSlotLocalPoint3D(CORE_SLOT, 0.36, -0.5, 0, 0),
    getSlotLocalPoint3D(CORE_SLOT, 0, -0.5, 0, 0),
  ]),
  focus: Object.freeze([
    getSlotLocalPoint3D(CORE_SLOT, -0.36, -0.5, FOCUS_Z_BOOST, 0),
    getSlotLocalPoint3D(CORE_SLOT, 0.36, -0.5, FOCUS_Z_BOOST, 0),
    getSlotLocalPoint3D(CORE_SLOT, 0, -0.5, FOCUS_Z_BOOST, 0),
  ]),
});
const CORE_GLOBE_CENTERS = Object.freeze({
  rest: Object.freeze(getSlotLocalPoint3D(CORE_SLOT, 0, 0.03, 0, 0.05)),
  focus: Object.freeze(getSlotLocalPoint3D(CORE_SLOT, 0, 0.03, FOCUS_Z_BOOST, 0.05)),
});

const WING_TETHERS = Object.freeze(
  ['bridge-hub-left', 'bridge-hub-right'].map((id) => {
    const wing = CONSOLE_SLOTS.find((s) => s.id === id);
    const restTop = getSlotLocalPoint3D(wing, 0, -0.5, 0, 0);
    const focusTop = getSlotLocalPoint3D(wing, 0, -0.5, FOCUS_Z_BOOST, 0);
    return Object.freeze({
      id,
      restTop,
      restFoot: Object.freeze({ x: restTop.x, y: DECK_Y, z: restTop.z }),
      focusTop,
      focusFoot: Object.freeze({ x: focusTop.x, y: DECK_Y, z: focusTop.z }),
    });
  }),
);

const CANOPY_STRUTS = Object.freeze(
  ['bridge-hub-menu', 'bridge-hub-secondary'].map((id) => {
    const pod = CONSOLE_SLOTS.find((s) => s.id === id);
    const restTop = getSlotLocalPoint3D(pod, 0, 0.5, 0, 0);
    const focusTop = getSlotLocalPoint3D(pod, 0, 0.5, FOCUS_Z_BOOST, 0);
    return Object.freeze({
      id,
      restTop,
      restRail: Object.freeze({
        x: restTop.x,
        y: 0.96 - 0.032 * restTop.x * restTop.x,
        z: -3.32 + 0.055 * restTop.x * restTop.x,
      }),
      focusTop,
      focusRail: Object.freeze({
        x: focusTop.x,
        y: 0.96 - 0.032 * focusTop.x * focusTop.x,
        z: -3.32 + 0.055 * focusTop.x * focusTop.x,
      }),
    });
  }),
);

// Precomputed astrolabe meridian & tilted orbital ring unit geometry.
const GLOBE_MERIDIAN_SEGMENTS = 16;
const GLOBE_MERIDIAN_UNIT = (() => {
  const arr = new Float32Array((GLOBE_MERIDIAN_SEGMENTS + 1) * 2);
  for (let i = 0; i <= GLOBE_MERIDIAN_SEGMENTS; i += 1) {
    const th = (i / GLOBE_MERIDIAN_SEGMENTS) * FULL_TURN;
    arr[i * 2] = Math.cos(th);
    arr[i * 2 + 1] = Math.sin(th);
  }
  return arr;
})();

const ORBIT_TILT_X = degToRad(66);
const ORBIT_TILT_Z = degToRad(-14);
const ORBIT_COS_TX = Math.cos(ORBIT_TILT_X);
const ORBIT_SIN_TX = Math.sin(ORBIT_TILT_X);
const ORBIT_COS_TZ = Math.cos(ORBIT_TILT_Z);
const ORBIT_SIN_TZ = Math.sin(ORBIT_TILT_Z);

const ORBIT_RING_SEGMENTS = 24;
const PRECOMPUTED_ORBIT_UNIT = (() => {
  const arr = new Float32Array((ORBIT_RING_SEGMENTS + 1) * 3);
  for (let i = 0; i <= ORBIT_RING_SEGMENTS; i += 1) {
    const ang = (i / ORBIT_RING_SEGMENTS) * FULL_TURN;
    const ox = Math.cos(ang);
    const oy = Math.sin(ang);
    const y1 = oy * ORBIT_COS_TX;
    const z1 = oy * ORBIT_SIN_TX;
    arr[i * 3] = ox * ORBIT_COS_TZ - y1 * ORBIT_SIN_TZ;
    arr[i * 3 + 1] = ox * ORBIT_SIN_TZ + y1 * ORBIT_COS_TZ;
    arr[i * 3 + 2] = z1;
  }
  return arr;
})();

const PITCH_LADDER_SEGMENTS = 10;
const PITCH_LADDER_BOW = Float32Array.from(
  { length: PITCH_LADDER_SEGMENTS + 1 },
  (_, i) => Math.sin((i / PITCH_LADDER_SEGMENTS) * Math.PI) * 4,
);

const SCRATCH_A = { x: 0, y: 0, depth: 0, scale: 0 };
const SCRATCH_B = { x: 0, y: 0, depth: 0, scale: 0 };

function projectPointsArray(points3D, cam) {
  const projected = new Array(points3D.length);
  for (let i = 0; i < points3D.length; i += 1) {
    const p3 = points3D[i];
    const p2 = projectPointWithCam(p3.x, p3.y, p3.z, cam);
    if (!p2) return null;
    projected[i] = p2;
  }
  return projected;
}

function projectSlotQuadWithCam(slot, cam, zBoost = 0) {
  const cached = SLOT_MESH_CACHE.get(slot.id);
  const mesh = cached && (zBoost === 0 || zBoost === FOCUS_Z_BOOST)
    ? (zBoost === FOCUS_Z_BOOST ? cached.focus : cached.rest)
    : buildSlotMesh3D(slot, zBoost);

  const corners = projectPointsArray(mesh.corners, cam);
  if (!corners) return null;
  const center = projectPointWithCam(mesh.center.x, mesh.center.y, mesh.center.z, cam);
  if (!center) return null;
  const poly = projectPointsArray(mesh.poly, cam) || corners;
  const backPoly = mesh.backPoly ? projectPointsArray(mesh.backPoly, cam) : null;

  let depthSum = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 4; i += 1) {
    const pt = corners[i];
    depthSum += pt.depth;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  return {
    slot,
    corners, // [TL, TR, BR, BL]
    poly,
    backPoly,
    center,
    avgDepth: depthSum * 0.25,
    bounds: {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    },
  };
}

export function projectSlotQuad(slot, camYaw, camPitch, metrics, zBoost = 0) {
  const cam = createCameraBasis(camYaw, camPitch, metrics);
  return projectSlotQuadWithCam(slot, cam, zBoost);
}

// Bilinear interpolation inside a projected quad (u in [0,1] left->right, v in [0,1] top->bottom).
export function quadBilinear(corners, u, v) {
  const [tl, tr, br, bl] = corners;
  const topX = lerp(tl.x, tr.x, u);
  const topY = lerp(tl.y, tr.y, u);
  const botX = lerp(bl.x, br.x, u);
  const botY = lerp(bl.y, br.y, u);
  return {
    x: lerp(topX, botX, v),
    y: lerp(topY, botY, v),
  };
}

// Exact convex-quad point containment test with optional screen-space padding.
export function pointInQuad(px, py, corners, paddingPx = 0) {
  if (!corners || corners.length !== 4) return false;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < 4; i += 1) {
    cx += corners[i].x;
    cy += corners[i].y;
  }
  cx *= 0.25;
  cy *= 0.25;

  const pts = paddingPx > 0
    ? corners.map((pt) => {
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      return { x: pt.x + (dx / len) * paddingPx, y: pt.y + (dy / len) * paddingPx };
    })
    : corners;

  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cross) < 1e-6) continue;
    const nextSign = cross > 0 ? 1 : -1;
    if (sign === 0) sign = nextSign;
    else if (sign !== nextSign) return false;
  }
  return true;
}

function projectConsoleCardsInternal(cam, metrics, focusedId = '') {
  const cards = [];
  for (let i = 0; i < CONSOLE_SLOTS.length; i += 1) {
    const slot = CONSOLE_SLOTS[i];
    const zBoost = slot.id === focusedId ? FOCUS_Z_BOOST : 0;
    const projected = projectSlotQuadWithCam(slot, cam, zBoost);
    if (projected) cards.push(projected);
  }
  // Painter's order: draw farthest cards first, closest / focused card on top.
  cards.sort((a, b) => b.avgDepth - a.avgDepth);
  return { metrics, cards, cam };
}

export function projectConsoleCards(camYaw, camPitch, width, height, focusedId = '') {
  const metrics = computeConsoleMetrics(width, height);
  const cam = createCameraBasis(camYaw, camPitch, metrics);
  return projectConsoleCardsInternal(cam, metrics, focusedId);
}

export function hitTestConsoleCards(cards, px, py, paddingPx = CONSOLE_CONFIG.hitPaddingPx) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  // Iterate front-to-back (reverse painter order) so closer cards win.
  for (let i = cards.length - 1; i >= 0; i -= 1) {
    if (pointInQuad(px, py, cards[i].corners, paddingPx)) {
      return cards[i];
    }
  }
  return null;
}

export function getSlotById(id) {
  return CONSOLE_SLOTS.find((slot) => slot.id === id) || null;
}

export function getSlotByZone(zone) {
  return CONSOLE_SLOTS.find((slot) => slot.zone === zone) || null;
}

function computeContentCacheKey(vm = {}) {
  return [
    vm.totalOwned,
    vm.mailPending,
    vm.availableShips,
    vm.researchValue,
    vm.claimReady ? 1 : 0,
    vm.autoHarvestStatus,
    vm.nextObjectiveTitle,
    vm.hasActiveExpedition ? 1 : 0,
    vm.travelData?.targetName || '',
    vm.travelData?.progress ?? -1,
    vm.travelData?.secondsLeft ?? -1,
    vm.maintenanceWarning ? 1 : 0,
    vm.fleetDamageLabel,
    vm.researchCostLabel,
    vm.isGazeControl ? 1 : 0,
    vm.voiceListening ? 1 : 0,
  ].join('|');
}

// Build live display payloads for the 3 primary orbital holo-stations + 2 overhead canopy switch pods.
export function buildConsoleCardContent(vm = {}) {
  const totalOwned = clamp(Number(vm.totalOwned) || 0, 0, 10);
  const mailPending = Number(vm.mailPending) || 0;
  const availableShips = Number(vm.availableShips) || 0;
  const researchValue = Number(vm.researchValue) || 0;
  const harvestShort = vm.claimReady
    ? '产出等待自动入库'
    : String(vm.autoHarvestStatus || '产出积累中').replace('自动收获', '收获');
  const nextTitle = vm.nextObjectiveTitle || '十星全部接管';
  const hasExp = Boolean(vm.hasActiveExpedition && vm.travelData);

  return {
    'bridge-hub-left': {
      ordinal: '01',
      code: 'PORT',
      title: '左舷总览',
      metric: `行星 ${totalOwned}/10 · 邮 ${mailPending}`,
      sub: vm.maintenanceWarning ? '[!] 维持警报 · 检查库存' : harvestShort,
      badge: mailPending > 0 ? `待办 ${mailPending}` : '自动入库',
      previewKind: 'overview',
      totalOwned,
      mailPending,
      warn: Boolean(vm.maintenanceWarning),
    },
    'bridge-hub-center': {
      ordinal: '02',
      code: 'CORE',
      title: '中枢星盘',
      metric: hasExp
        ? `远征 ${vm.travelData.targetName} ${vm.travelData.progress}%`
        : `目标 · ${nextTitle}`,
      sub: hasExp ? `跃迁剩余 ${vm.travelData.secondsLeft}s` : '展开全息星域指挥',
      badge: hasExp ? '航行中' : `占领 ${totalOwned}/10`,
      previewKind: 'starfield',
      totalOwned,
      progressRatio: hasExp ? clamp((Number(vm.travelData.progress) || 0) / 100, 0, 1) : 0,
    },
    'bridge-hub-right': {
      ordinal: '03',
      code: 'STBD',
      title: '右舷舰队',
      metric: `可用 ${availableShips} 舰 · 研 ${researchValue}`,
      sub: vm.fleetDamageLabel === '舰队完好' ? '建造 · 维修 · 贸易' : `${vm.fleetDamageLabel} · 建造维修`,
      badge: vm.researchCostLabel || 'x1.00',
      previewKind: 'fleet',
      availableShips,
      researchValue,
      damaged: vm.fleetDamageLabel && vm.fleetDamageLabel !== '舰队完好',
      warn: Boolean(vm.maintenanceWarning),
    },
    'bridge-hub-menu': {
      ordinal: 'M',
      code: 'SYS',
      title: '系统菜单',
      sub: vm.isGazeControl ? '操控 · 语音 · 存档' : '镜腿 · 语音 · 存档',
    },
    'bridge-hub-secondary': hasExp
      ? {
        ordinal: 'T',
        code: 'WARP',
        title: `航行 ${vm.travelData.progress}%`,
        sub: `剩余 ${vm.travelData.secondsLeft}s`,
      }
      : {
        ordinal: 'V',
        code: 'COM',
        title: vm.voiceListening ? '停止聆听' : '语音指令',
        sub: vm.voiceListening ? '请说出舰桥口令' : '声控导航与建造',
      },
  };
}

function tracePoly(ctx, pts) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function strokePoly(ctx, pts) {
  tracePoly(ctx, pts);
  ctx.stroke();
}

function fillPoly(ctx, pts) {
  tracePoly(ctx, pts);
  ctx.fill();
}

function appendQuadSegment(ctx, corners, u0, v0, u1, v1) {
  const [tl, tr, br, bl] = corners;
  const ax = (tl.x + (tr.x - tl.x) * u0) * (1 - v0) + (bl.x + (br.x - bl.x) * u0) * v0;
  const ay = (tl.y + (tr.y - tl.y) * u0) * (1 - v0) + (bl.y + (br.y - bl.y) * u0) * v0;
  const bx = (tl.x + (tr.x - tl.x) * u1) * (1 - v1) + (bl.x + (br.x - bl.x) * u1) * v1;
  const by = (tl.y + (tr.y - tl.y) * u1) * (1 - v1) + (bl.y + (br.y - bl.y) * u1) * v1;
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
}

function drawQuadSegment(ctx, corners, u0, v0, u1, v1) {
  ctx.beginPath();
  appendQuadSegment(ctx, corners, u0, v0, u1, v1);
  ctx.stroke();
}

function appendFootprintRing(ctx, cx, cz, radius, cam) {
  let started = false;
  for (let i = 0; i <= FOOTPRINT_SEGMENTS; i += 1) {
    const wx = cx + PRECOMPUTED_FOOTPRINT_UNIT[i * 2] * radius;
    const wz = cz + PRECOMPUTED_FOOTPRINT_UNIT[i * 2 + 1] * radius;
    if (!projectInto(wx, DECK_Y, wz, cam, SCRATCH_A)) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      started = true;
    } else {
      ctx.lineTo(SCRATCH_A.x, SCRATCH_A.y);
    }
  }
}

function drawStarBucket(ctx, stars, cam, fillStyle) {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  let count = 0;
  const maxX = cam.width - 4;
  const maxY = cam.height - 22;
  for (let i = 0; i < stars.length; i += 1) {
    const s = stars[i];
    if (!projectInto(s[0], s[1], s[2], cam, SCRATCH_A)) continue;
    const x = SCRATCH_A.x;
    const y = SCRATCH_A.y;
    if (x < 4 || x > maxX || y < 24 || y > maxY) continue;
    ctx.moveTo(x - 0.7, y - 0.7);
    ctx.lineTo(x + 0.7, y - 0.7);
    ctx.lineTo(x + 0.7, y + 0.7);
    ctx.lineTo(x - 0.7, y + 0.7);
    ctx.closePath();
    count += 1;
  }
  if (count > 0) ctx.fill();
}

// Layer 1 + 2: Deep-space parallax star dust + 3D Orbital Astrolabe Projector Deck + Drop-Tethers + Overhead Canopy Rail.
function drawOrbitalHolodeckStage(ctx, cam, focusedId, alpha, dashState) {
  if (alpha <= 0.03) return;
  const a = clamp(alpha, 0, 1);

  // 1. Subtle deep-space 3D parallax star field (2 batched fills instead of 16 fillRects)
  if (a >= 0.16) {
    drawStarBucket(ctx, PARALLAX_STARS_DIM, cam, greenAlpha(0.21 * a));
    drawStarBucket(ctx, PARALLAX_STARS_BRIGHT, cam, greenAlpha(0.27 * a));
  }

  // 2. 3D Tilted Orbital Projector Table (precomputed XZ rings)
  for (let r = 0; r < PRECOMPUTED_DECK_RINGS.length; r += 1) {
    const ring = PRECOMPUTED_DECK_RINGS[r];
    setDash(ctx, ring.dash, ring.dashKey, dashState);
    ctx.lineWidth = ring.width;
    ctx.strokeStyle = greenAlpha(ring.alpha * a);
    const coords = ring.coords;
    let started = false;
    ctx.beginPath();
    for (let i = 0; i < coords.length; i += 2) {
      if (!projectInto(coords[i], DECK_Y, coords[i + 1], cam, SCRATCH_A)) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
        started = true;
      } else {
        ctx.lineTo(SCRATCH_A.x, SCRATCH_A.y);
      }
    }
    ctx.stroke();
  }

  // 8 radial azimuth spokes batched into 1 stroke (was 8)
  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha(0.14 * a);
  ctx.beginPath();
  for (let i = 0; i < PRECOMPUTED_SPOKES.length; i += 4) {
    if (
      !projectInto(PRECOMPUTED_SPOKES[i], DECK_Y, PRECOMPUTED_SPOKES[i + 1], cam, SCRATCH_A)
      || !projectInto(PRECOMPUTED_SPOKES[i + 2], DECK_Y, PRECOMPUTED_SPOKES[i + 3], cam, SCRATCH_B)
    ) {
      continue;
    }
    ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
    ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
  }
  ctx.stroke();

  // 12 outer orbital perimeter bearing ticks batched into 1 stroke (was 12)
  if (a >= 0.16) {
    ctx.strokeStyle = greenAlpha(0.28 * a);
    ctx.beginPath();
    for (let i = 0; i < PRECOMPUTED_BEARING_TICKS.length; i += 4) {
      if (
        !projectInto(PRECOMPUTED_BEARING_TICKS[i], DECK_Y, PRECOMPUTED_BEARING_TICKS[i + 1], cam, SCRATCH_A)
        || !projectInto(PRECOMPUTED_BEARING_TICKS[i + 2], DECK_Y, PRECOMPUTED_BEARING_TICKS[i + 3], cam, SCRATCH_B)
      ) {
        continue;
      }
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
    }
    ctx.stroke();
  }

  // 3. Holographic projection cone beams batched into 1 stroke (was 3)
  const coreFocused = focusedId === 'bridge-hub-center';
  const coneTargets = coreFocused ? CORE_CONE_TARGETS.focus : CORE_CONE_TARGETS.rest;
  setDash(ctx, DASH_CONE, '3,4', dashState);
  ctx.lineWidth = coreFocused ? 1.2 : 1;
  ctx.strokeStyle = greenAlpha((coreFocused ? 0.36 : 0.18) * a);
  ctx.beginPath();
  for (let i = 0; i < CORE_CONE_BASES.length; i += 1) {
    const b3 = CORE_CONE_BASES[i];
    const t3 = coneTargets[i];
    if (!projectInto(b3.x, b3.y, b3.z, cam, SCRATCH_A) || !projectInto(t3.x, t3.y, t3.z, cam, SCRATCH_B)) continue;
    ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
    ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
  }
  ctx.stroke();

  // 4. Vertical elevation drop-tethers & orbital deck footprints for Port & Starboard Wing Consoles
  const leftWingFoc = focusedId === 'bridge-hub-left';
  const rightWingFoc = focusedId === 'bridge-hub-right';
  if (!leftWingFoc && !rightWingFoc) {
    // Batch both unfocused tethers into 1 dashed stroke + both footprints into 1 solid stroke
    setDash(ctx, DASH_TETHER, '3,3', dashState);
    ctx.lineWidth = 1;
    ctx.strokeStyle = greenAlpha(0.24 * a);
    ctx.beginPath();
    for (let i = 0; i < WING_TETHERS.length; i += 1) {
      const w = WING_TETHERS[i];
      if (!projectInto(w.restTop.x, w.restTop.y, w.restTop.z, cam, SCRATCH_A)) continue;
      if (!projectInto(w.restFoot.x, w.restFoot.y, w.restFoot.z, cam, SCRATCH_B)) continue;
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
    }
    ctx.stroke();

    setDash(ctx, DASH_SOLID, 'solid', dashState);
    ctx.strokeStyle = greenAlpha(0.28 * a);
    ctx.beginPath();
    for (let i = 0; i < WING_TETHERS.length; i += 1) {
      const foot = WING_TETHERS[i].restFoot;
      appendFootprintRing(ctx, foot.x, foot.z, 0.13, cam);
    }
    ctx.stroke();
  } else {
    for (let i = 0; i < WING_TETHERS.length; i += 1) {
      const w = WING_TETHERS[i];
      const isFoc = focusedId === w.id;
      const top3 = isFoc ? w.focusTop : w.restTop;
      const foot3 = isFoc ? w.focusFoot : w.restFoot;
      if (!projectInto(top3.x, top3.y, top3.z, cam, SCRATCH_A)) continue;
      if (!projectInto(foot3.x, foot3.y, foot3.z, cam, SCRATCH_B)) continue;
      setDash(ctx, DASH_TETHER, '3,3', dashState);
      ctx.lineWidth = isFoc ? 1.4 : 1;
      ctx.strokeStyle = greenAlpha((isFoc ? 0.62 : 0.24) * a);
      ctx.beginPath();
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
      ctx.stroke();

      setDash(ctx, DASH_SOLID, 'solid', dashState);
      ctx.strokeStyle = greenAlpha((isFoc ? 0.72 : 0.28) * a);
      ctx.beginPath();
      appendFootprintRing(ctx, foot3.x, foot3.z, isFoc ? 0.18 : 0.13, cam);
      ctx.stroke();
    }
  }

  // 5. Overhead curved cockpit canopy structural arch + short struts holding the overhead switch pods
  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha(0.18 * a);
  ctx.beginPath();
  let archStarted = false;
  for (let i = 0; i < PRECOMPUTED_CANOPY_ARCH.length; i += 3) {
    if (!projectInto(PRECOMPUTED_CANOPY_ARCH[i], PRECOMPUTED_CANOPY_ARCH[i + 1], PRECOMPUTED_CANOPY_ARCH[i + 2], cam, SCRATCH_A)) {
      continue;
    }
    if (!archStarted) {
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      archStarted = true;
    } else {
      ctx.lineTo(SCRATCH_A.x, SCRATCH_A.y);
    }
  }
  ctx.stroke();

  const menuPodFoc = focusedId === 'bridge-hub-menu';
  const secPodFoc = focusedId === 'bridge-hub-secondary';
  setDash(ctx, DASH_STRUT, '2,3', dashState);
  ctx.lineWidth = 1;
  if (!menuPodFoc && !secPodFoc) {
    ctx.strokeStyle = greenAlpha(0.22 * a);
    ctx.beginPath();
    for (let i = 0; i < CANOPY_STRUTS.length; i += 1) {
      const s = CANOPY_STRUTS[i];
      if (!projectInto(s.restTop.x, s.restTop.y, s.restTop.z, cam, SCRATCH_A)) continue;
      if (!projectInto(s.restRail.x, s.restRail.y, s.restRail.z, cam, SCRATCH_B)) continue;
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
    }
    ctx.stroke();
  } else {
    for (let i = 0; i < CANOPY_STRUTS.length; i += 1) {
      const s = CANOPY_STRUTS[i];
      const isFoc = focusedId === s.id;
      const top3 = isFoc ? s.focusTop : s.restTop;
      const rail3 = isFoc ? s.focusRail : s.restRail;
      if (!projectInto(top3.x, top3.y, top3.z, cam, SCRATCH_A)) continue;
      if (!projectInto(rail3.x, rail3.y, rail3.z, cam, SCRATCH_B)) continue;
      ctx.strokeStyle = greenAlpha((isFoc ? 0.56 : 0.22) * a);
      ctx.beginPath();
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      ctx.lineTo(SCRATCH_B.x, SCRATCH_B.y);
      ctx.stroke();
    }
  }
  setDash(ctx, DASH_SOLID, 'solid', dashState);
}

// Project and draw the live 3D wireframe Perseus star-globe & 10-planet orbital status ring inside the central astrolabe.
function drawCenterAstrolabeHologram(ctx, card, info, cam, alpha, isFocused, dashState) {
  if (alpha < 0.16) return;
  const slot = card.slot;
  const globeCenter = isFocused ? CORE_GLOBE_CENTERS.focus : CORE_GLOBE_CENTERS.rest;
  if (!projectInto(globeCenter.x, globeCenter.y, globeCenter.z, cam, SCRATCH_A)) return;
  const center2X = SCRATCH_A.x;
  const center2Y = SCRATCH_A.y;
  const center2Scale = SCRATCH_A.scale;

  const r = Math.min(slot.w, slot.h) * 0.195;
  const a = clamp(alpha, 0, 1);
  const spinPhase = cam.camYaw * 0.85;
  const gcx = globeCenter.x;
  const gcy = globeCenter.y;
  const gcz = globeCenter.z;

  // 1. Both meridian arcs batched into 1 stroke (was 2)
  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha((isFocused ? 0.36 : 0.20) * a);
  ctx.beginPath();
  for (let m = 0; m < 2; m += 1) {
    const phi = spinPhase + (m * Math.PI) / 2;
    const rCosP = r * Math.cos(phi);
    const rSinP = r * Math.sin(phi);
    let started = false;
    for (let i = 0; i <= GLOBE_MERIDIAN_SEGMENTS; i += 1) {
      const c = GLOBE_MERIDIAN_UNIT[i * 2];
      const s = GLOBE_MERIDIAN_UNIT[i * 2 + 1];
      if (!projectInto(gcx + c * rCosP, gcy + s * r, gcz + c * rSinP, cam, SCRATCH_A)) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
        started = true;
      } else {
        ctx.lineTo(SCRATCH_A.x, SCRATCH_A.y);
      }
    }
  }
  ctx.stroke();

  // 2. Globe outer silhouette circle
  const screenR = clamp(r * center2Scale, 10, 34);
  ctx.lineWidth = isFocused ? 1.3 : 1;
  ctx.strokeStyle = greenAlpha((isFocused ? 0.56 : 0.32) * a);
  ctx.beginPath();
  ctx.arc(center2X, center2Y, screenR, 0, FULL_TURN);
  ctx.stroke();

  // 3. Tilted 3D Perseus planetary orbit ring using precomputed tilted unit vectors
  const orbitR = r * 1.62;
  setDash(ctx, DASH_TETHER, '3,3', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha((isFocused ? 0.52 : 0.28) * a);
  ctx.beginPath();
  let orbStarted = false;
  for (let i = 0; i < PRECOMPUTED_ORBIT_UNIT.length; i += 3) {
    const ok = projectInto(
      gcx + PRECOMPUTED_ORBIT_UNIT[i] * orbitR,
      gcy + PRECOMPUTED_ORBIT_UNIT[i + 1] * orbitR,
      gcz + PRECOMPUTED_ORBIT_UNIT[i + 2] * orbitR,
      cam,
      SCRATCH_A,
    );
    if (!ok) {
      orbStarted = false;
      continue;
    }
    if (!orbStarted) {
      ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
      orbStarted = true;
    } else {
      ctx.lineTo(SCRATCH_A.x, SCRATCH_A.y);
    }
  }
  ctx.stroke();
  setDash(ctx, DASH_SOLID, 'solid', dashState);

  const projectOrbitAngle = (ang) => {
    const ox = Math.cos(ang) * orbitR;
    const oy = Math.sin(ang) * orbitR;
    const y1 = oy * ORBIT_COS_TX;
    const z1 = oy * ORBIT_SIN_TX;
    return projectInto(
      gcx + (ox * ORBIT_COS_TZ - y1 * ORBIT_SIN_TZ),
      gcy + (ox * ORBIT_SIN_TZ + y1 * ORBIT_COS_TZ),
      gcz + z1,
      cam,
      SCRATCH_A,
    );
  };

  // Active expedition warp arc along the orbital ring
  if (info.progressRatio > 0.01) {
    const steps = Math.max(4, Math.round(20 * info.progressRatio));
    ctx.lineWidth = 2;
    ctx.strokeStyle = greenAlpha(a);
    ctx.beginPath();
    let wStarted = false;
    for (let i = 0; i <= steps; i += 1) {
      const ang = -Math.PI * 0.5 + (i / 20) * FULL_TURN;
      if (!projectOrbitAngle(ang)) continue;
      if (!wStarted) {
        ctx.moveTo(SCRATCH_A.x, SCRATCH_A.y);
        wStarted = true;
      } else {
        ctx.lineTo(SCRATCH_A.x, SCRATCH_A.y);
      }
    }
    ctx.stroke();
  }

  // 10 Perseus planet orbital nodes batched into at most 1 fill (owned) + 1 stroke (unowned) (was 10 calls!)
  const owned = clamp(Number(info.totalOwned) || 0, 0, 10);
  const ownedR = isFocused ? 2.1 : 1.7;
  if (owned > 0) {
    ctx.fillStyle = greenAlpha((isFocused ? 0.96 : 0.72) * a);
    ctx.beginPath();
    for (let i = 0; i < owned; i += 1) {
      const ang = -Math.PI * 0.5 + (i / 10) * FULL_TURN + spinPhase * 0.25;
      if (!projectOrbitAngle(ang)) continue;
      ctx.moveTo(SCRATCH_A.x + ownedR, SCRATCH_A.y);
      ctx.arc(SCRATCH_A.x, SCRATCH_A.y, ownedR, 0, FULL_TURN);
    }
    ctx.fill();
  }
  if (owned < 10) {
    ctx.strokeStyle = greenAlpha((isFocused ? 0.48 : 0.28) * a);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = owned; i < 10; i += 1) {
      const ang = -Math.PI * 0.5 + (i / 10) * FULL_TURN + spinPhase * 0.25;
      if (!projectOrbitAngle(ang)) continue;
      ctx.moveTo(SCRATCH_A.x + 1.5, SCRATCH_A.y);
      ctx.arc(SCRATCH_A.x, SCRATCH_A.y, 1.5, 0, FULL_TURN);
    }
    ctx.stroke();
  }
}

// Interior low-visual-mass tactical vector motifs projected cleanly into each station's tilted plane.
function drawWingTacticalVisual(ctx, corners, info, alpha, isFocused, dashState) {
  const a = clamp(alpha, 0, 1);
  ctx.strokeStyle = greenAlpha((isFocused ? 0.52 : 0.28) * a);
  ctx.lineWidth = 1;
  setDash(ctx, DASH_SOLID, 'solid', dashState);

  if (info.previewKind === 'overview') {
    // Slanted header separator + spectrum baseline batched into 1 stroke
    ctx.beginPath();
    appendQuadSegment(ctx, corners, 0.08, 0.25, 0.92, 0.25);
    appendQuadSegment(ctx, corners, 0.12, 0.54, 0.88, 0.54);
    ctx.stroke();

    // 10-planet colony signal spectrum batched into 2 strokes (owned + unowned; was 10!)
    const owned = clamp(Number(info.totalOwned) || 0, 0, 10);
    if (owned > 0) {
      ctx.lineWidth = isFocused ? 2 : 1.5;
      ctx.strokeStyle = greenAlpha((isFocused ? 0.78 : 0.46) * a);
      ctx.beginPath();
      for (let i = 0; i < owned; i += 1) {
        const u = lerp(0.16, 0.84, i / 9);
        appendQuadSegment(ctx, corners, u, 0.54, u, 0.34 + (i % 3) * 0.03);
      }
      ctx.stroke();
    }
    if (owned < 10) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = greenAlpha(0.22 * a);
      ctx.beginPath();
      for (let i = owned; i < 10; i += 1) {
        const u = lerp(0.16, 0.84, i / 9);
        appendQuadSegment(ctx, corners, u, 0.54, u, 0.50);
      }
      ctx.stroke();
    }

    // Small wireframe mail beacon if pending mail exists (1 batched stroke)
    if (info.mailPending > 0) {
      const mTL = quadBilinear(corners, 0.74, 0.32);
      const mTR = quadBilinear(corners, 0.88, 0.32);
      const mBR = quadBilinear(corners, 0.88, 0.44);
      const mBL = quadBilinear(corners, 0.74, 0.44);
      const mMid = quadBilinear(corners, 0.81, 0.39);
      ctx.lineWidth = 1;
      ctx.strokeStyle = greenAlpha((isFocused ? 0.88 : 0.54) * a);
      ctx.beginPath();
      ctx.moveTo(mTL.x, mTL.y);
      ctx.lineTo(mTR.x, mTR.y);
      ctx.lineTo(mBR.x, mBR.y);
      ctx.lineTo(mBL.x, mBL.y);
      ctx.closePath();
      ctx.moveTo(mTL.x, mTL.y);
      ctx.lineTo(mMid.x, mMid.y);
      ctx.lineTo(mTR.x, mTR.y);
      ctx.stroke();
    }
    return;
  }

  // Header separator hairline for fleet / generic morph
  drawQuadSegment(ctx, corners, 0.08, 0.25, 0.92, 0.25);

  if (info.previewKind === 'fleet') {
    const appendShip = (u, v, s) => {
      const nose = quadBilinear(corners, u, v - s);
      const lw = quadBilinear(corners, u - s * 1.1, v + s * 0.9);
      const tail = quadBilinear(corners, u, v + s * 0.35);
      const rw = quadBilinear(corners, u + s * 1.1, v + s * 0.9);
      ctx.moveTo(nose.x, nose.y);
      ctx.lineTo(rw.x, rw.y);
      ctx.lineTo(tail.x, tail.y);
      ctx.lineTo(lw.x, lw.y);
      ctx.closePath();
    };

    const focusMul = isFocused ? 1.15 : 0.85;
    if (info.damaged) {
      setDash(ctx, DASH_DAMAGE, '2,2', dashState);
    }

    // Lead ship
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = greenAlpha(0.68 * focusMul * a);
    ctx.beginPath();
    appendShip(0.50, 0.37, 0.062);
    ctx.stroke();

    // Wingmen batched into 1 stroke (was 2)
    ctx.lineWidth = 1;
    ctx.strokeStyle = greenAlpha(0.40 * focusMul * a);
    ctx.beginPath();
    appendShip(0.32, 0.47, 0.048);
    appendShip(0.68, 0.47, 0.048);
    ctx.stroke();

    setDash(ctx, DASH_SOLID, 'solid', dashState);

    // Research efficiency gauge line beneath the formation
    const resRatio = clamp((Number(info.researchValue) || 0) / 100, 0.08, 1);
    ctx.lineWidth = 1;
    ctx.strokeStyle = greenAlpha(0.22 * a);
    drawQuadSegment(ctx, corners, 0.16, 0.57, 0.84, 0.57);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = greenAlpha((isFocused ? 0.82 : 0.46) * a);
    drawQuadSegment(ctx, corners, 0.16, 0.57, 0.16 + 0.68 * resRatio, 0.57);
  }
}

// Draw volumetric dual-plane parallax wireframe backplane + batched corner depth struts behind a 3D station.
function drawVolumetricBackplane(ctx, frontPoly, backPoly, alpha, isFocused, dashState) {
  if (!backPoly || !frontPoly || backPoly.length !== frontPoly.length || alpha < 0.18) return;
  const a = clamp(alpha, 0, 1);

  setDash(ctx, DASH_TETHER, '3,3', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha((isFocused ? 0.34 : 0.16) * a);
  strokePoly(ctx, backPoly);

  // Connecting corner Z-struts batched into 1 stroke (was 3-4 separate strokes per card!)
  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.strokeStyle = greenAlpha((isFocused ? 0.28 : 0.13) * a);
  ctx.beginPath();
  for (let i = 0; i < frontPoly.length; i += 2) {
    ctx.moveTo(backPoly[i].x, backPoly[i].y);
    ctx.lineTo(frontPoly[i].x, frontPoly[i].y);
  }
  ctx.stroke();
}

function quadRowWidth(corners, v) {
  const left = quadBilinear(corners, 0, v);
  const right = quadBilinear(corners, 1, v);
  return Math.max(24, Math.hypot(right.x - left.x, right.y - left.y));
}

function fitCanvasText(ctx, text, maxWidth) {
  const str = String(text ?? '');
  if (!str || !Number.isFinite(maxWidth) || maxWidth <= 8 || typeof ctx.measureText !== 'function') {
    return str;
  }
  if (ctx.measureText(str).width <= maxWidth) return str;
  const ellipsis = '…';
  let lo = 0;
  let hi = str.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(str.slice(0, mid) + ellipsis).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${str.slice(0, lo)}${ellipsis}` : ellipsis;
}

function drawFittedText(ctx, text, x, y, maxWidth, fontWeight, baseSize, fontFamily, minSize = 8) {
  const str = String(text ?? '');
  if (!str) return;
  let size = baseSize;
  ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
  if (typeof ctx.measureText === 'function' && Number.isFinite(maxWidth) && maxWidth > 8) {
    while (size > minSize && ctx.measureText(str).width > maxWidth) {
      size -= 1;
      ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    }
  }
  const fitted = fitCanvasText(ctx, str, maxWidth);
  ctx.fillText(fitted, x, y, maxWidth);
}

// Draw crisp corner lock chevrons on a chamfered polygon when focused (batched into 1 stroke!).
function drawPolyLockAccents(ctx, poly, alpha, dashState) {
  if (!poly || poly.length < 4) return;
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = greenAlpha(alpha);
  setDash(ctx, DASH_SOLID, 'solid', dashState);
  const n = poly.length;
  ctx.beginPath();
  let drawn = false;
  for (let i = 0; i < n; i += 1) {
    const prev = poly[(i - 1 + n) % n];
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const dPrev = Math.hypot(prev.x - curr.x, prev.y - curr.y);
    const dNext = Math.hypot(next.x - curr.x, next.y - curr.y);
    if (dPrev < 28 || dNext < 28) {
      const f1 = Math.min(0.45, 7 / Math.max(1, dPrev));
      const f2 = Math.min(0.45, 7 / Math.max(1, dNext));
      ctx.moveTo(lerp(curr.x, prev.x, f1), lerp(curr.y, prev.y, f1));
      ctx.lineTo(curr.x, curr.y);
      ctx.lineTo(lerp(curr.x, next.x, f2), lerp(curr.y, next.y, f2));
      drawn = true;
    }
  }
  if (drawn) ctx.stroke();
}

function drawHeroStation(ctx, card, info, options = {}) {
  const {
    isFocused = false,
    dwellProgress = 0,
    alpha = 1,
    cornersOverride = null,
    polyOverride = null,
    isTemple = false,
    cam = null,
    hideBackplane = false,
    dashState = null,
  } = options;
  if (alpha <= 0.03) return;

  const corners = cornersOverride || card.corners;
  const frontPoly = polyOverride || card.poly || corners;
  const quadW = Math.max(44, Math.abs(corners[1].x - corners[0].x));
  const quadH = Math.max(44, Math.abs(corners[3].y - corners[0].y));
  const a = clamp(alpha, 0, 1);

  // 1. Volumetric rear holographic plane (drawn behind front glass face for real 3D parallax thickness)
  if (!hideBackplane && card.backPoly) {
    drawVolumetricBackplane(ctx, frontPoly, card.backPoly, a, isFocused, dashState);
  }

  // 2. Single-pass blended black occlusion + monochrome-green luminance fill (halves polygon fills!)
  const aIdx = alphaIdx(a);
  ctx.fillStyle = isFocused ? CARD_FILL_12[aIdx] : CARD_FILL_05[aIdx];
  fillPoly(ctx, frontPoly);

  // 3. Outer chamfered structural wireframe border
  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = isFocused ? 1.9 : 1;
  ctx.strokeStyle = isFocused ? greenAlpha(a) : greenAlpha(0.50 * a);
  strokePoly(ctx, frontPoly);

  // Wing outer heavy structural anchor rail
  if (card.slot.shape === 'wing-left') {
    ctx.lineWidth = isFocused ? 3 : 2;
    ctx.strokeStyle = greenAlpha((isFocused ? 0.96 : 0.62) * a);
    drawQuadSegment(ctx, corners, 0.02, 0.08, 0.02, 0.72);
  } else if (card.slot.shape === 'wing-right') {
    ctx.lineWidth = isFocused ? 3 : 2;
    ctx.strokeStyle = greenAlpha((isFocused ? 0.96 : 0.62) * a);
    drawQuadSegment(ctx, corners, 0.98, 0.08, 0.98, 0.72);
  }

  // Corner lock accents when aimed/focused
  if (isFocused) {
    drawPolyLockAccents(ctx, frontPoly, a, dashState);
  }

  // 4. Station-specific live 3D holographic interior visual
  const isCore = card.slot.shape === 'octagon';
  if (isCore && cam && !cornersOverride) {
    drawCenterAstrolabeHologram(ctx, card, info, cam, a, isFocused, dashState);
  } else {
    drawWingTacticalVisual(ctx, corners, info, a, isFocused, dashState);
  }

  // 5. Dwell charge rail along the bottom bevel
  if (isFocused && dwellProgress > 0.01) {
    const half = 0.34 * clamp(dwellProgress, 0, 1);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = greenAlpha(a);
    drawQuadSegment(ctx, corners, 0.5 - half, 0.96, 0.5 + half, 0.96);
  }

  // 6. Crisp typography fitted strictly to each projected polygon row (prevents overflow when angled/chamfered).
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const quantizedScale = cornersOverride
    ? 1.05
    : Math.round(clamp(quadW / 120, 0.75, 1.25) * 4) / 4;

  if (isCore) {
    const titlePt = quadBilinear(corners, 0.5, 0.15);
    const metricPt = quadBilinear(corners, 0.5, 0.72);
    const subPt = quadBilinear(corners, 0.5, 0.82);

    const titleMaxW = Math.max(36, quadRowWidth(corners, 0.15) * 0.72);
    const metricMaxW = Math.max(36, quadRowWidth(corners, 0.72) * 0.74);
    const subMaxW = Math.max(34, quadRowWidth(corners, 0.82) * 0.66);

    const titleSize = Math.round(clamp(14.5 * quantizedScale, 11, 18));
    const metaSize = Math.round(clamp(10 * quantizedScale, 9, 12));
    const subSize = Math.round(clamp(9 * quantizedScale, 8, 11));

    ctx.fillStyle = isFocused ? greenAlpha(a) : greenAlpha(0.88 * a);
    const corePrefix = isFocused ? (isTemple ? '▶ ' : '◆ ') : '◇ ';
    drawFittedText(ctx, `${corePrefix}${info.title}`, titlePt.x, titlePt.y, titleMaxW, isFocused ? 600 : 500, titleSize, 'sans-serif', 9);

    if (quadH >= 62) {
      ctx.fillStyle = greenAlpha((isFocused ? 0.96 : 0.72) * a);
      drawFittedText(ctx, info.metric, metricPt.x, metricPt.y, metricMaxW, 500, metaSize, 'monospace', 7.5);
    }

    if (quadH >= 70 && a >= 0.40) {
      ctx.fillStyle = greenAlpha(0.56 * a);
      drawFittedText(ctx, info.sub, subPt.x, subPt.y, subMaxW, 400, subSize, 'sans-serif', 7.5);
    }
    return;
  }

  // Swept Wing Consoles (Port / Starboard)
  const titlePt = quadBilinear(corners, 0.5, 0.14);
  const metricPt = quadBilinear(corners, 0.5, 0.69);
  const subPt = quadBilinear(corners, 0.5, 0.83);

  const titleMaxW = Math.max(40, quadRowWidth(corners, 0.14) * 0.78);
  const metricMaxW = Math.max(40, quadRowWidth(corners, 0.69) * 0.84);
  const subMaxW = Math.max(38, quadRowWidth(corners, 0.83) * 0.78);

  const titleSize = Math.round(clamp(13.5 * quantizedScale, 11, 16));
  const metaSize = Math.round(clamp(10 * quantizedScale, 9, 12));
  const subSize = Math.round(clamp(9 * quantizedScale, 8, 11));

  ctx.fillStyle = isFocused ? greenAlpha(a) : greenAlpha(0.88 * a);
  const wingPrefix = isFocused ? (isTemple ? '▶ ' : '◆ ') : '';
  drawFittedText(ctx, `${wingPrefix}${info.title}`, titlePt.x, titlePt.y, titleMaxW, isFocused ? 600 : 500, titleSize, 'sans-serif', 9);

  if (quadH >= 48) {
    ctx.fillStyle = greenAlpha((isFocused ? 0.94 : 0.72) * a);
    drawFittedText(ctx, info.metric, metricPt.x, metricPt.y, metricMaxW, 500, metaSize, 'monospace', 8);
  }

  if (quadH >= 56 && a >= 0.40) {
    ctx.fillStyle = greenAlpha((info.warn ? 0.92 : 0.56) * a);
    drawFittedText(ctx, info.sub, subPt.x, subPt.y, subMaxW, 400, subSize, 'sans-serif', 8);
  }
}

// Draw overhead canopy switch pods (系统菜单 / 语音指令 or 航行详情).
function drawCanopyPod(ctx, card, info, options = {}) {
  const {
    isFocused = false,
    dwellProgress = 0,
    alpha = 1,
    isTemple = false,
    dashState = null,
  } = options;
  if (alpha <= 0.03) return;

  const corners = card.corners;
  const frontPoly = card.poly || corners;
  const quadW = Math.max(44, Math.abs(corners[1].x - corners[0].x));
  const a = clamp(alpha, 0, 1);

  if (card.backPoly) {
    drawVolumetricBackplane(ctx, frontPoly, card.backPoly, a * 0.85, isFocused, dashState);
  }

  // Single-pass blended fill (was 2 fills!)
  const aIdx = alphaIdx(a);
  ctx.fillStyle = isFocused ? CARD_FILL_12[aIdx] : CARD_FILL_04[aIdx];
  fillPoly(ctx, frontPoly);

  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = isFocused ? 1.8 : 1;
  ctx.strokeStyle = isFocused ? greenAlpha(a) : greenAlpha(0.46 * a);
  strokePoly(ctx, frontPoly);

  // Top canopy mounting bracket line
  ctx.lineWidth = isFocused ? 2.2 : 1.4;
  ctx.strokeStyle = greenAlpha((isFocused ? 0.92 : 0.50) * a);
  drawQuadSegment(ctx, corners, 0.16, 0.03, 0.84, 0.03);

  if (isFocused && dwellProgress > 0.01) {
    const half = 0.36 * clamp(dwellProgress, 0, 1);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = greenAlpha(a);
    drawQuadSegment(ctx, corners, 0.5 - half, 0.94, 0.5 + half, 0.94);
  }

  const titlePt = quadBilinear(corners, 0.5, 0.30);
  const subPt = quadBilinear(corners, 0.5, 0.76);
  const titleMaxW = Math.max(38, quadRowWidth(corners, 0.30) * 0.76);
  const subMaxW = Math.max(36, quadRowWidth(corners, 0.76) * 0.74);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isFocused ? greenAlpha(a) : greenAlpha(0.82 * a);
  const prefix = isFocused ? (isTemple ? '▶ ' : '◆ ') : '◇ ';
  drawFittedText(ctx, `${prefix}${info.title}`, titlePt.x, titlePt.y, titleMaxW, isFocused ? 600 : 500, 11.5, 'sans-serif', 9);

  if (a >= 0.40) {
    ctx.fillStyle = greenAlpha(0.56 * a);
    drawFittedText(ctx, info.sub, subPt.x, subPt.y, subMaxW, 400, 8.5, 'monospace', 7.5);
  }
}

// Top cockpit aviation-style sliding heading / azimuth tape (batched tick strokes).
function drawCockpitHeadingTape(ctx, width, camYaw, vm, alpha, dashState) {
  if (alpha <= 0.03) return;
  const a = clamp(alpha, 0, 1);
  const compact = width < 380;
  const tapeW = Math.min(184, Math.round(width * (compact ? 0.52 : 0.42)));
  const cx = width * 0.5;
  const left = cx - tapeW * 0.5;
  const right = cx + tapeW * 0.5;
  const tapeY = 17;

  // Flanking micro station badges
  ctx.textBaseline = 'middle';
  ctx.font = '500 9.5px monospace';
  ctx.fillStyle = greenAlpha(0.68 * a);
  ctx.textAlign = 'left';
  ctx.fillText(compact ? 'PERSEUS' : 'PERSEUS // 舰桥', 6, 11);

  ctx.textAlign = 'right';
  ctx.fillText(vm.isGazeControl ? GAZE_DWELL_BADGE : '[镜腿 · 滑选]', width - 6, 11);

  // Combine wing accent brackets + tape baseline + minor ticks into 1 single stroke!
  const yawDeg = (camYaw * 180) / Math.PI;
  const pxPerDeg = tapeW / 52;
  const halfFade = tapeW * 0.52;
  let zeroX = null;

  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha(0.24 * a);
  ctx.beginPath();
  ctx.moveTo(6, 21);
  ctx.lineTo(Math.max(12, left - 10), 21);
  ctx.moveTo(Math.min(width - 12, right + 10), 21);
  ctx.lineTo(width - 6, 21);
  ctx.moveTo(left, tapeY);
  ctx.lineTo(right, tapeY);
  for (let deg = -30; deg <= 30; deg += 5) {
    if (deg % 10 === 0) continue;
    const x = cx + (deg - yawDeg) * pxPerDeg;
    if (x < left + 3 || x > right - 3) continue;
    ctx.moveTo(x, tapeY - 2.5);
    ctx.lineTo(x, tapeY);
  }
  ctx.stroke();

  ctx.strokeStyle = greenAlpha(0.46 * a);
  ctx.beginPath();
  for (let deg = -30; deg <= 30; deg += 10) {
    const x = cx + (deg - yawDeg) * pxPerDeg;
    if (x < left + 3 || x > right - 3) continue;
    if (deg === 0) {
      zeroX = x;
      continue;
    }
    ctx.moveTo(x, tapeY - 4.5);
    ctx.lineTo(x, tapeY);
  }
  ctx.stroke();

  if (zeroX !== null) {
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = greenAlpha(0.86 * a);
    ctx.beginPath();
    ctx.moveTo(zeroX, tapeY - 6);
    ctx.lineTo(zeroX, tapeY);
    ctx.stroke();
  }

  // Degree labels (skip during deep transition fade to save glyph rasterization)
  if (a >= 0.35) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '400 8px monospace';
    for (let deg = -30; deg <= 30; deg += 10) {
      const x = cx + (deg - yawDeg) * pxPerDeg;
      if (x < left + 3 || x > right - 3) continue;
      const isZero = deg === 0;
      const edgeFade = clamp(1 - Math.abs(x - cx) / halfFade, 0.2, 1);
      ctx.fillStyle = greenAlpha((isZero ? 0.88 : 0.48) * edgeFade * a);
      ctx.fillText(isZero ? '0°' : (deg > 0 ? `+${deg}` : `${deg}`), x, 2);
    }
  }

  // Center fixed downward lubber chevron pointing at current head azimuth
  ctx.fillStyle = greenAlpha(0.92 * a);
  ctx.beginPath();
  ctx.moveTo(cx, tapeY + 1);
  ctx.lineTo(cx - 3.5, tapeY + 5.5);
  ctx.lineTo(cx + 3.5, tapeY + 5.5);
  ctx.closePath();
  ctx.fill();
}

// Lateral curved flight-deck pitch ladders (batched: 3 draw calls total instead of 14!).
function drawLateralPitchLadders(ctx, width, height, camPitch, alpha, dashState) {
  if (alpha <= 0.03) return;
  const a = clamp(alpha, 0, 1);
  const topY = 46;
  const botY = height - 42;
  const midY = (topY + botY) * 0.5;
  const span = Math.max(60, botY - topY);
  const pitchNorm = clamp(camPitch / CONSOLE_CONFIG.maxPitchRad, -1, 1);

  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = 1;

  // 1. Both side bracket curves + minor graduation notches batched into 1 stroke
  ctx.strokeStyle = greenAlpha(0.20 * a);
  ctx.beginPath();
  for (let s = 0; s < 2; s += 1) {
    const baseX = s === 0 ? 8 : width - 8;
    const curveDir = s === 0 ? 1 : -1;
    for (let i = 0; i <= PITCH_LADDER_SEGMENTS; i += 1) {
      const f = i / PITCH_LADDER_SEGMENTS;
      const y = topY + (botY - topY) * f;
      const x = baseX + PITCH_LADDER_BOW[i] * curveDir;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }
  for (let k = -2; k <= 2; k += 1) {
    if (k === 0) continue;
    const y = midY + (k * 0.22 + pitchNorm * 0.24) * span;
    if (y < topY + 4 || y > botY - 4) continue;
    ctx.moveTo(10, y);
    ctx.lineTo(13.5, y);
    ctx.moveTo(width - 10, y);
    ctx.lineTo(width - 13.5, y);
  }
  ctx.stroke();

  // 2. Horizon ticks across both sides in 1 stroke
  const horizonY = midY + pitchNorm * 0.24 * span;
  if (horizonY >= topY + 4 && horizonY <= botY - 4) {
    ctx.strokeStyle = greenAlpha(0.42 * a);
    ctx.beginPath();
    ctx.moveTo(10, horizonY);
    ctx.lineTo(16, horizonY);
    ctx.moveTo(width - 10, horizonY);
    ctx.lineTo(width - 16, horizonY);
    ctx.stroke();
  }

  // 3. Both active pitch indicator pips in 1 fill
  const pipY = clamp(midY - pitchNorm * (span * 0.36), topY + 6, botY - 6);
  ctx.fillStyle = greenAlpha(0.72 * a);
  ctx.beginPath();
  ctx.moveTo(15, pipY);
  ctx.lineTo(11, pipY - 2.5);
  ctx.lineTo(11, pipY + 2.5);
  ctx.closePath();
  ctx.moveTo(width - 15, pipY);
  ctx.lineTo(width - 11, pipY - 2.5);
  ctx.lineTo(width - 11, pipY + 2.5);
  ctx.closePath();
  ctx.fill();
}

// Bottom integrated holotable plinth telemetry readout (live resources anchored beneath orbital table).
function drawBottomTelemetryPlinth(ctx, width, height, vm, alpha, dashState) {
  if (alpha <= 0.03) return;
  const a = clamp(alpha, 0, 1);
  const items = Array.isArray(vm.resourceItems) ? vm.resourceItems : [];
  const barH = 19;
  const yTop = height - barH - 2;
  const yBot = height - 2;
  const pad = width < 380 ? 14 : 36;
  const cut = 10;

  ctx.fillStyle = blackAlpha(0.82 * a);
  ctx.beginPath();
  ctx.moveTo(pad + cut, yTop);
  ctx.lineTo(width - pad - cut, yTop);
  ctx.lineTo(width - pad, yBot);
  ctx.lineTo(pad, yBot);
  ctx.closePath();
  ctx.fill();

  setDash(ctx, DASH_SOLID, 'solid', dashState);
  ctx.lineWidth = 1;
  ctx.strokeStyle = greenAlpha(0.28 * a);
  ctx.beginPath();
  ctx.moveTo(pad, yBot);
  ctx.lineTo(pad + cut, yTop);
  ctx.lineTo(width - pad - cut, yTop);
  ctx.lineTo(width - pad, yBot);
  ctx.stroke();

  if (items.length >= 4) {
    const line = `人 ${items[0].value}  ·  能 ${items[1].value}  ·  合 ${items[2].value}  ·  舰 ${items[3].value}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '500 10.5px monospace';
    ctx.fillStyle = greenAlpha(0.84 * a);
    ctx.fillText(line, width * 0.5, (yTop + yBot) * 0.5 + 0.5, width - pad * 2 - 12);
  }
}

// Precision sci-fi open diamond/chevron targeting sight (all 4 corner brackets batched into 1 stroke!).
function drawTacticalReticle(ctx, cx, cy, progress, locked, blocked, targetCenter, compactLock, alpha, dashState) {
  if (alpha <= 0.03) return;
  const a = clamp(alpha, 0, 1);
  setDash(ctx, DASH_SOLID, 'solid', dashState);

  // Optional subtle targeting tether when locked onto an off-center 3D station
  if (locked && targetCenter && !blocked) {
    const dist = Math.hypot(targetCenter.x - cx, targetCenter.y - cy);
    if (dist > 16) {
      setDash(ctx, DASH_STRUT, '2,3', dashState);
      ctx.lineWidth = 1;
      ctx.strokeStyle = greenAlpha(0.34 * a);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(targetCenter.x, targetCenter.y);
      ctx.stroke();
      setDash(ctx, DASH_SOLID, 'solid', dashState);
    }
  }

  // 4 diagonal corner brackets batched into 1 stroke (was 4 strokes!)
  const r = locked ? (compactLock ? 7.5 : 10.5) : 13;
  const arm = locked ? (compactLock ? 3.5 : 4.5) : 3.8;
  ctx.lineWidth = locked ? 1.7 : 1.1;
  ctx.strokeStyle = blocked
    ? greenAlpha(0.42 * a)
    : locked
      ? greenAlpha(a)
      : greenAlpha(0.62 * a);

  ctx.beginPath();
  // TL
  ctx.moveTo(cx - r + arm, cy - r);
  ctx.lineTo(cx - r, cy - r);
  ctx.lineTo(cx - r, cy - r + arm);
  // TR
  ctx.moveTo(cx + r - arm, cy - r);
  ctx.lineTo(cx + r, cy - r);
  ctx.lineTo(cx + r, cy - r + arm);
  // BR
  ctx.moveTo(cx + r - arm, cy + r);
  ctx.lineTo(cx + r, cy + r);
  ctx.lineTo(cx + r, cy + r - arm);
  // BL
  ctx.moveTo(cx - r + arm, cy + r);
  ctx.lineTo(cx - r, cy + r);
  ctx.lineTo(cx - r, cy + r - arm);
  ctx.stroke();

  // Subtle center diamond aim pip
  const pip = locked ? (compactLock ? 1.8 : 2.4) : 1.8;
  ctx.fillStyle = blocked ? greenAlpha(0.46 * a) : greenAlpha(a);
  ctx.beginPath();
  ctx.moveTo(cx, cy - pip);
  ctx.lineTo(cx + pip, cy);
  ctx.lineTo(cx, cy + pip);
  ctx.lineTo(cx - pip, cy);
  ctx.closePath();
  ctx.fill();

  // Kinetic dwell charge arc sweeping outside the brackets
  if (progress > 0.01) {
    const p = clamp(progress, 0, 1);
    const chargeR = r + (compactLock ? 3.2 : 4.5);
    ctx.lineWidth = 1;
    ctx.strokeStyle = greenAlpha(0.24 * a);
    ctx.beginPath();
    ctx.arc(cx, cy, chargeR, 0, FULL_TURN);
    ctx.stroke();

    ctx.lineWidth = compactLock ? 2.2 : 2.6;
    ctx.strokeStyle = greenAlpha(a);
    ctx.beginPath();
    ctx.arc(cx, cy, chargeR, -Math.PI / 2, -Math.PI / 2 + FULL_TURN * p);
    ctx.stroke();
  }
}

function interpolateQuad(fromCorners, toRect, t) {
  const targetCorners = [
    { x: toRect.x, y: toRect.y },
    { x: toRect.x + toRect.width, y: toRect.y },
    { x: toRect.x + toRect.width, y: toRect.y + toRect.height },
    { x: toRect.x, y: toRect.y + toRect.height },
  ];
  return fromCorners.map((pt, i) => ({
    x: lerp(pt.x, targetCorners[i].x, t),
    y: lerp(pt.y, targetCorners[i].y, t),
  }));
}

function interpolatePolyToRect(fromPoly, toRect, t) {
  if (!fromPoly || fromPoly.length < 4) return null;
  const cx = toRect.x + toRect.width * 0.5;
  const cy = toRect.y + toRect.height * 0.5;
  const hw = toRect.width * 0.5;
  const hh = toRect.height * 0.5;
  return fromPoly.map((pt) => {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const sx = Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : 10;
    const sy = Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : 10;
    const k = Math.min(sx, sy);
    const tx = clamp(cx + dx * k, toRect.x, toRect.x + toRect.width);
    const ty = clamp(cy + dy * k, toRect.y, toRect.y + toRect.height);
    return {
      x: lerp(pt.x, tx, t),
      y: lerp(pt.y, ty, t),
    };
  });
}

export function drawBridgeConsole(ctx, state = {}) {
  if (!ctx) return;
  const width = Math.max(220, Number(state.width) || 456);
  const height = Math.max(180, Number(state.height) || 316);
  const camYaw = Number(state.camYaw) || 0;
  const camPitch = Number(state.camPitch) || 0;
  const focusedId = state.focusedId || '';
  const dwellProgress = clamp(Number(state.dwellProgress) || 0, 0, 1);
  const showCrosshair = Boolean(state.showCrosshair);
  const blocked = Boolean(state.blocked);
  const isTemple = Boolean(state.isTemple);
  const vm = state.viewModel || {};
  const anim = state.transition || null; // { kind: 'expand' | 'collapse', targetId, progress: 0..1 }

  ctx.clearRect(0, 0, width, height);

  const dashState = { key: '' };
  const projection = state.projection || projectConsoleCards(camYaw, camPitch, width, height, focusedId);
  const { metrics, cards } = projection;
  const cam = projection.cam || createCameraBasis(camYaw, camPitch, metrics);
  const contentMap = state.contentMap || buildConsoleCardContent(vm);

  const expandT = anim && anim.kind === 'expand' ? easeOutCubic(anim.progress) : 0;
  const collapseT = anim && anim.kind === 'collapse' ? (1 - easeOutCubic(anim.progress)) : 0;
  const activeMorphT = anim ? Math.max(expandT, collapseT) : 0;
  const bgAlpha = 1 - activeMorphT * 0.88;
  const expandRect = { x: 4, y: 4, width: width - 8, height: height - 8 };
  const topSafe = 24;
  const botSafe = height - 22;

  // 1. Deep-space star dust + 3D Orbital Astrolabe Projector Table + Drop-Tethers + Overhead Canopy Rail
  drawOrbitalHolodeckStage(ctx, cam, anim ? '' : focusedId, bgAlpha, dashState);

  // 2. Draw non-transitioning 3D stations in painter's order (farthest -> nearest)
  let morphCard = null;
  let focusedCard = null;
  const cardAlpha = anim ? clamp(1 - activeMorphT * 1.15, 0, 1) : 1;
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    const id = card.slot.id;
    if (id === focusedId) focusedCard = card;
    if (anim && anim.targetId === id) {
      morphCard = card;
      continue;
    }
    if (cardAlpha <= 0.03) continue;
    const info = contentMap[id];
    if (!info) continue;
    const isFocused = id === focusedId && !anim;
    if (card.slot.kind === 'panel') {
      drawHeroStation(ctx, card, info, {
        isFocused,
        dwellProgress: isFocused ? dwellProgress : 0,
        alpha: cardAlpha,
        isTemple,
        cam,
        dashState,
      });
    } else {
      drawCanopyPod(ctx, card, info, {
        isFocused,
        dwellProgress: isFocused ? dwellProgress : 0,
        alpha: cardAlpha,
        isTemple,
        dashState,
      });
    }
  }

  // 3. Lateral curved cockpit pitch ladders
  drawLateralPitchLadders(ctx, width, height, camPitch, bgAlpha, dashState);

  // Cleanly mask top heading & bottom plinth bands without software ctx.save()/ctx.clip() mask overhead
  ctx.clearRect(0, 0, width, topSafe);
  ctx.clearRect(0, botSafe, width, height - botSafe);

  // 4. Top dynamic sliding heading tape + Bottom integrated resource plinth
  drawCockpitHeadingTape(ctx, width, camYaw, vm, bgAlpha, dashState);
  drawBottomTelemetryPlinth(ctx, width, height, vm, bgAlpha, dashState);

  // 5. Draw expanding / collapsing station unclipped on top (smoothly detaching & unfolding forward)
  if (morphCard && anim) {
    const info = contentMap[morphCard.slot.id];
    const morphedCorners = interpolateQuad(morphCard.corners, expandRect, activeMorphT);
    const morphedPoly = interpolatePolyToRect(morphCard.poly, expandRect, activeMorphT);
    if (info) {
      drawHeroStation(ctx, morphCard, info, {
        isFocused: true,
        dwellProgress: anim.kind === 'expand' ? 1 : 0,
        alpha: 1,
        cornersOverride: morphedCorners,
        polyOverride: morphedPoly,
        isTemple,
        hideBackplane: true,
        dashState,
      });
    }
  }

  // 6. Tactical diamond-chevron targeting sight (hidden during transition & temple mode)
  if (showCrosshair && !anim) {
    const compactLock = Boolean(focusedCard && focusedCard.slot.kind === 'dock');
    drawTacticalReticle(
      ctx,
      metrics.cx,
      metrics.cy,
      dwellProgress,
      Boolean(focusedId),
      blocked,
      focusedCard ? focusedCard.center : null,
      compactLock,
      1,
      dashState,
    );
  }

  ctx.flush?.();
}

export class BridgeConsoleController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.now = typeof callbacks.now === 'function' ? callbacks.now : defaultNow;
    this.scheduleFrame = typeof callbacks.scheduleFrame === 'function'
      ? callbacks.scheduleFrame
      : defaultScheduleFrame;
    this.cancelFrame = typeof callbacks.cancelFrame === 'function'
      ? callbacks.cancelFrame
      : defaultCancelFrame;

    this.width = Number(callbacks.width) || 456;
    this.height = Number(callbacks.height) || 316;
    this.dwellMs = Number(callbacks.dwellMs) || CONSOLE_CONFIG.dwellMs;
    this.confirmFrameMs = Number(callbacks.confirmFrameMs) || CONSOLE_CONFIG.confirmFrameMs;
    this.expandMs = Number(callbacks.expandMs) || CONSOLE_CONFIG.expandMs;
    this.collapseMs = Number(callbacks.collapseMs) || CONSOLE_CONFIG.collapseMs;
    this.transitionDelayMs = callbacks.transitionDelayMs !== undefined
      ? Math.max(0, Number(callbacks.transitionDelayMs) || 0)
      : CONSOLE_CONFIG.transitionDelayMs;

    this.active = false;
    this.isGazeMode = true;
    this.context = null;
    this.frameHandle = null;
    this.frameScheduledDelayMs = 0;

    this.camYaw = 0;
    this.camPitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;

    this.focusedId = '';
    this.focusSince = 0;
    this.latchedId = '';
    this.blockedPose = null;
    this.transitionBlockedUntil = 0;
    this._pendingTransitionDelayMs = 0;
    this.dwellProgress = 0;

    this.transition = null; // { kind: 'expand'|'collapse', targetId, startedAt, durationMs, onDone, renderedOnce }
    this.lastRenderKey = '';
    this.dirty = true;
    this._cachedContentKey = '';
    this._cachedContentMap = null;
  }

  setViewport(width, height) {
    const nextW = Math.max(220, Math.floor(Number(width) || 456));
    const nextH = Math.max(80, Math.floor(Number(height) || 316));
    if (nextW === this.width && nextH === this.height) return;
    this.width = nextW;
    this.height = nextH;
    this.context = null;
    this.lastRenderKey = '';
    this.markDirty();
  }

  start(options = {}) {
    this.stop();
    this.active = true;
    this.isGazeMode = options.isGazeMode !== false;
    this.context = null;
    this.dirty = true;
    this.lastRenderKey = '';
    this.dwellProgress = 0;
    this.latchedId = '';
    this.focusSince = 0;
    this.transition = null;

    const initialTargetId = options.initialFocusId || '';
    const collapseFromZone = options.collapseFromZone || '';
    const collapseSlot = collapseFromZone ? getSlotByZone(collapseFromZone) : null;
    const transitionDelayMs = options.transitionDelayMs !== undefined
      ? Math.max(0, Number(options.transitionDelayMs) || 0)
      : this.transitionDelayMs;

    if (this.isGazeMode) {
      const startYaw = clamp((Number(options.initialYaw) || 0) * CONSOLE_CONFIG.yawGain, -CONSOLE_CONFIG.maxYawRad, CONSOLE_CONFIG.maxYawRad);
      const startPitch = clamp((Number(options.initialPitch) || 0) * CONSOLE_CONFIG.pitchGain, -CONSOLE_CONFIG.maxPitchRad, CONSOLE_CONFIG.maxPitchRad);
      this.camYaw = startYaw;
      this.camPitch = startPitch;
      this.targetYaw = startYaw;
      this.targetPitch = startPitch;
      this.focusedId = '';
      if (collapseSlot) {
        this.blockedPose = null;
        this.transitionBlockedUntil = 0;
        this._pendingTransitionDelayMs = 0;
      } else {
        this.beginTransitionDelay(transitionDelayMs, this.now());
      }
    } else {
      const focusSlot = getSlotById(initialTargetId) || collapseSlot || getSlotById('bridge-hub-center');
      this.focusedId = focusSlot ? focusSlot.id : 'bridge-hub-center';
      this.camYaw = focusSlot ? focusSlot.aimYaw : 0;
      this.camPitch = focusSlot ? focusSlot.aimPitch : 0;
      this.targetYaw = this.camYaw;
      this.targetPitch = this.camPitch;
      this.blockedPose = null;
      this.transitionBlockedUntil = 0;
      this._pendingTransitionDelayMs = 0;
    }

    if (collapseSlot) {
      this.transition = {
        kind: 'collapse',
        targetId: collapseSlot.id,
        startedAt: this.now(),
        durationMs: this.collapseMs,
        onDone: null,
        renderedOnce: false,
        postDelayMs: transitionDelayMs,
      };
    }

    this.step(this.now());
  }

  stop(options = {}) {
    this.active = false;
    if (this.frameHandle) {
      this.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.frameScheduledDelayMs = 0;
    if (!options.skipClear) {
      this.clearCanvas();
    }
    this.context = null;
    this.transition = null;
    this.blockedPose = null;
    this.transitionBlockedUntil = 0;
    this._pendingTransitionDelayMs = 0;
    this.dwellProgress = 0;
    this.lastRenderKey = '';
  }

  clearCanvas() {
    const ctx = this.context;
    if (!ctx) return;
    try {
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.flush?.();
    } catch {
      // Ignore detached canvas errors during hide/unload.
    }
  }

  markDirty() {
    this.dirty = true;
    if (this.active && (!this.frameHandle || this.frameScheduledDelayMs > CONSOLE_CONFIG.frameIntervalMs)) {
      this.queueNextFrame(CONSOLE_CONFIG.frameIntervalMs);
    }
  }

  requireMove() {
    this.blockedPose = [this.camYaw, this.camPitch];
    this.transitionBlockedUntil = 0;
    this._pendingTransitionDelayMs = 0;
    this.latchedId = '';
    this.focusSince = 0;
    this.dwellProgress = 0;
  }

  beginTransitionDelay(delayMs = this.transitionDelayMs, now = this.now()) {
    const waitMs = Math.max(0, Number(delayMs) || 0);
    this.blockedPose = null;
    this.latchedId = '';
    this.focusSince = 0;
    this.dwellProgress = 0;
    if (this.focusedId) {
      this.focusedId = '';
      this.callbacks.onFocusChange?.('', null);
    }
    if (waitMs > 0) {
      this.transitionBlockedUntil = now + waitMs;
      this._pendingTransitionDelayMs = this.context ? 0 : waitMs;
    } else {
      this.transitionBlockedUntil = 0;
      this._pendingTransitionDelayMs = 0;
    }
    this.dirty = true;
  }

  setGazeAngles(rawYawRad, rawPitchRad) {
    if (!this.active || !this.isGazeMode) return;
    // Ignore gaze updates during active expand morph so unfolding stays rock-steady
    if (this.transition && this.transition.kind === 'expand') return;
    const nextYaw = clamp((Number(rawYawRad) || 0) * CONSOLE_CONFIG.yawGain, -CONSOLE_CONFIG.maxYawRad, CONSOLE_CONFIG.maxYawRad);
    const nextPitch = clamp((Number(rawPitchRad) || 0) * CONSOLE_CONFIG.pitchGain, -CONSOLE_CONFIG.maxPitchRad, CONSOLE_CONFIG.maxPitchRad);
    const deadband = CONSOLE_CONFIG.gazeDeadbandRad;
    if (Math.abs(nextYaw - this.targetYaw) < deadband && Math.abs(nextPitch - this.targetPitch) < deadband) {
      return;
    }
    this.targetYaw = nextYaw;
    this.targetPitch = nextPitch;
    this.dirty = true;
    if (!this.frameHandle || this.frameScheduledDelayMs > CONSOLE_CONFIG.frameIntervalMs) {
      this.queueNextFrame(CONSOLE_CONFIG.mountRetryMs);
    }
  }

  setTempleFocus(targetId) {
    if (!this.active || this.isGazeMode) return;
    const slot = getSlotById(targetId) || getSlotById('bridge-hub-center');
    if (!slot) return;
    this.focusedId = slot.id;
    this.targetYaw = slot.aimYaw;
    this.targetPitch = slot.aimPitch;
    this.dirty = true;
    if (!this.frameHandle || this.frameScheduledDelayMs > CONSOLE_CONFIG.frameIntervalMs) {
      this.queueNextFrame(CONSOLE_CONFIG.mountRetryMs);
    }
  }

  hitTestScreenPoint(x, y) {
    const { cards } = projectConsoleCards(this.camYaw, this.camPitch, this.width, this.height, this.focusedId);
    const hit = hitTestConsoleCards(cards, x, y, CONSOLE_CONFIG.hitPaddingPx);
    return hit ? hit.slot : null;
  }

  triggerExpand(targetId, onDone, startedAt = this.now()) {
    if (!this.active) {
      onDone?.();
      return;
    }
    const slot = getSlotById(targetId);
    if (!slot || slot.kind !== 'panel') {
      onDone?.();
      return;
    }
    if (this.transition && this.transition.kind === 'expand') return;
    this.focusedId = slot.id;
    if (this.isGazeMode) {
      // Hold camera steady while card unfolds directly out of its locked 3D position
      this.targetYaw = this.camYaw;
      this.targetPitch = this.camPitch;
    } else {
      this.targetYaw = slot.aimYaw;
      this.targetPitch = slot.aimPitch;
    }
    this.dwellProgress = 1;
    this.transition = {
      kind: 'expand',
      targetId: slot.id,
      startedAt,
      durationMs: this.expandMs,
      onDone,
      renderedOnce: false,
    };
    this.dirty = true;
    if (!this.frameHandle || this.frameScheduledDelayMs > CONSOLE_CONFIG.frameIntervalMs) {
      this.queueNextFrame(CONSOLE_CONFIG.transitionFrameIntervalMs);
    }
  }

  queueNextFrame(delayMs = CONSOLE_CONFIG.frameIntervalMs) {
    if (!this.active) return;
    if (this.frameHandle) {
      this.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.frameScheduledDelayMs = delayMs;
    this.frameHandle = this.scheduleFrame((ts) => {
      this.frameHandle = null;
      this.frameScheduledDelayMs = 0;
      this.step(ts);
    }, delayMs);
  }

  getCachedContentMap(vm) {
    const key = computeContentCacheKey(vm);
    if (key === this._cachedContentKey && this._cachedContentMap) {
      return this._cachedContentMap;
    }
    this._cachedContentKey = key;
    this._cachedContentMap = buildConsoleCardContent(vm);
    return this._cachedContentMap;
  }

  step(now = this.now()) {
    if (!this.active) return;
    const frameStart = this.now();

    if (!this.context && typeof this.callbacks.createCanvas === 'function') {
      try {
        this.context = this.callbacks.createCanvas() || null;
      } catch {
        // Canvas node may not be mounted yet on the very first tick.
      }
      // If a collapse transition or entry delay was queued before canvas mount finished, align to first visible frame.
      if (this.context && this.transition && !this.transition.renderedOnce) {
        this.transition.startedAt = now;
      }
      if (this.context && !this.transition && this._pendingTransitionDelayMs > 0) {
        this.transitionBlockedUntil = now + this._pendingTransitionDelayMs;
        this._pendingTransitionDelayMs = 0;
      }
    }

    // 1. Smoothly approach target camera yaw & pitch
    const smooth = this.isGazeMode ? CONSOLE_CONFIG.cameraSmoothing : CONSOLE_CONFIG.templeCameraSmoothing;
    const dYaw = this.targetYaw - this.camYaw;
    const dPitch = this.targetPitch - this.camPitch;
    const cameraMoving = Math.abs(dYaw) > 0.002 || Math.abs(dPitch) > 0.002;
    if (cameraMoving) {
      this.camYaw += dYaw * smooth;
      this.camPitch += dPitch * smooth;
      if (Math.abs(this.targetYaw - this.camYaw) <= 0.002) this.camYaw = this.targetYaw;
      if (Math.abs(this.targetPitch - this.camPitch) <= 0.002) this.camPitch = this.targetPitch;
    }

    // 2. Advance expand / collapse transition if active
    let transitionRender = null;
    if (this.transition) {
      const elapsed = Math.max(0, now - this.transition.startedAt);
      const ratio = clamp(elapsed / Math.max(1, this.transition.durationMs), 0, 1);
      transitionRender = {
        kind: this.transition.kind,
        targetId: this.transition.targetId,
        progress: ratio,
      };
      if (ratio >= 1) {
        const finished = this.transition;
        this.transition = null;
        if (finished.kind === 'expand') {
          finished.onDone?.();
          // Skip wasted final canvas flush if onDone already navigated away and stopped this controller.
          if (this.active) {
            this.renderFrame(transitionRender);
          }
          return;
        }
        transitionRender = null;
        if (this.isGazeMode) {
          this.beginTransitionDelay(finished.postDelayMs ?? this.transitionDelayMs, now);
        }
        this.dirty = true;
      }
    }

    // 3. In Gaze mode (when not animating), evaluate tactical sight hit-test and dwell charging
    let dwellAnimating = false;
    let projectedForFrame = null;
    let transitionLocked = false;
    let isBlocked = false;
    if (this.isGazeMode && !this.transition) {
      if (this.transitionBlockedUntil > 0 && now >= this.transitionBlockedUntil) {
        this.transitionBlockedUntil = 0;
      }
      transitionLocked = this.transitionBlockedUntil > 0 && now < this.transitionBlockedUntil;

      if (
        this.blockedPose
        && Math.hypot(this.camYaw - this.blockedPose[0], this.camPitch - this.blockedPose[1]) >= CONSOLE_CONFIG.unlockAngleRad
      ) {
        this.blockedPose = null;
      }

      isBlocked = transitionLocked || Boolean(this.blockedPose);
      const projection = projectConsoleCards(this.camYaw, this.camPitch, this.width, this.height, this.focusedId);
      const hit = !isBlocked
        ? hitTestConsoleCards(projection.cards, projection.metrics.cx, projection.metrics.cy, CONSOLE_CONFIG.hitPaddingPx)
        : null;
      const nextId = hit ? hit.slot.id : '';

      if (nextId !== this.focusedId) {
        this.focusedId = nextId;
        this.focusSince = nextId ? now : 0;
        this.latchedId = '';
        this.dwellProgress = 0;
        this.callbacks.onFocusChange?.(nextId, hit ? hit.slot : null);
      } else {
        // Focus unchanged -> reuse exact same 3D projection inside drawBridgeConsole (cuts projection work in half!)
        projectedForFrame = projection;
      }

      if (hit && this.focusedId === nextId) {
        if (this.latchedId === nextId) {
          this.dwellProgress = 0;
        } else {
          const held = Math.max(0, now - this.focusSince);
          this.dwellProgress = clamp(held / this.dwellMs, 0, 1);
          dwellAnimating = true;
          if (held >= this.dwellMs + this.confirmFrameMs) {
            this.latchedId = nextId;
            this.dwellProgress = 1;
            const slot = hit.slot;
            if (slot.kind === 'panel') {
              this.triggerExpand(slot.id, () => {
                this.callbacks.onConfirm?.(slot.id, slot);
              }, now);
              transitionRender = {
                kind: 'expand',
                targetId: slot.id,
                progress: 0,
              };
            } else {
              this.callbacks.onConfirm?.(slot.id, slot);
              if (!this.active) return;
            }
          }
        }
      } else {
        this.dwellProgress = 0;
      }
    }

    // 4. Render frame only when visual state changed (zero redundant idle flushes)
    const vm = this.callbacks.getViewModel?.() || {};
    const renderKey = [
      this.width,
      this.height,
      Math.round(this.camYaw * 360),
      Math.round(this.camPitch * 360),
      this.focusedId,
      Math.round(this.dwellProgress * 28),
      isBlocked ? 1 : 0,
      this.isGazeMode ? 1 : 0,
      transitionRender ? `${transitionRender.kind}:${Math.round(transitionRender.progress * 40)}` : '',
      vm.totalOwned,
      vm.availableShips,
      vm.mailPending,
      vm.autoHarvestStatus,
      vm.travelData?.progress ?? -1,
      vm.voiceListening ? 1 : 0,
    ].join('|');

    if (this.dirty || renderKey !== this.lastRenderKey || !this.context) {
      this.renderFrame(transitionRender, vm, projectedForFrame, isBlocked);
      if (this.context) {
        if (this.transition) this.transition.renderedOnce = true;
        this.lastRenderKey = renderKey;
        this.dirty = false;
      }
    }

    // 5. Sleep at 0% CPU when completely idle; wake cleanly on gaze/focus/dirty or when the 0.5s transition delay expires.
    const needContinuousFrame = !this.context
      || Boolean(this.transition)
      || cameraMoving
      || dwellAnimating;
    if (this.active) {
      if (needContinuousFrame) {
        const targetInterval = !this.context
          ? CONSOLE_CONFIG.mountRetryMs
          : this.transition
            ? CONSOLE_CONFIG.transitionFrameIntervalMs
            : CONSOLE_CONFIG.frameIntervalMs;
        const elapsed = Math.max(0, this.now() - frameStart);
        this.queueNextFrame(Math.max(8, targetInterval - elapsed));
      } else if (transitionLocked) {
        const remaining = Math.max(8, Math.ceil(this.transitionBlockedUntil - now));
        this.queueNextFrame(remaining);
      }
    }
  }

  renderFrame(transitionRender = null, vmInput = null, projection = null, blockedOverride = null) {
    if (!this.context) return;
    const vm = vmInput || this.callbacks.getViewModel?.() || {};
    const blocked = blockedOverride !== null
      ? Boolean(blockedOverride)
      : (Boolean(this.blockedPose) || (this.transitionBlockedUntil > 0 && this.now() < this.transitionBlockedUntil));
    drawBridgeConsole(this.context, {
      width: this.width,
      height: this.height,
      camYaw: this.camYaw,
      camPitch: this.camPitch,
      focusedId: this.focusedId,
      dwellProgress: this.dwellProgress,
      showCrosshair: this.isGazeMode,
      blocked,
      isTemple: !this.isGazeMode,
      viewModel: vm,
      contentMap: this.getCachedContentMap(vm),
      projection,
      transition: transitionRender,
    });
  }
}
