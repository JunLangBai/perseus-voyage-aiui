// Bridge 3-Zone Spatial Console & Expanded Panel Model
// Defines the 3 main bridge workspaces (left/center/right) plus the pseudo-3D orbital holodeck console ('bridge-hub').

export const BRIDGE_HUB_SCREEN = 'bridge-hub';

export const BRIDGE_ZONES = Object.freeze([
  'bridge-left',
  'bridge-center',
  'bridge-right',
]);

export const BRIDGE_CONFIG = Object.freeze({
  transitionMs: 260,
  expandMs: 260,
  collapseMs: 240,
  dwellMs: 1100,
  transitionDelayMs: 500,
});

const ZONE_META = Object.freeze({
  'bridge-left': Object.freeze({
    id: 'bridge-left',
    index: 0,
    ordinal: '01',
    shortLabel: '左舷总览',
    title: '左舷 · 殖民总览',
    consoleTitle: '左舷总览',
    consoleSub: '产出 · 殖民邮件',
    leftHint: '',
    rightHint: '中枢星盘 ►',
    consoleYawDeg: -19,
    consolePitchDeg: -6,
  }),
  'bridge-center': Object.freeze({
    id: 'bridge-center',
    index: 1,
    ordinal: '02',
    shortLabel: '中枢星盘',
    title: '中枢 · 星域指挥',
    consoleTitle: '中枢星盘',
    consoleSub: '星域 · 战略指挥',
    leftHint: '◄ 左舷总览',
    rightHint: '右舷舰队 ►',
    consoleYawDeg: 0,
    consolePitchDeg: 1.6,
  }),
  'bridge-right': Object.freeze({
    id: 'bridge-right',
    index: 2,
    ordinal: '03',
    shortLabel: '右舷舰队',
    title: '右舷 · 舰队贸易',
    consoleTitle: '右舷舰队',
    consoleSub: '建造 · 维修 · 贸易',
    leftHint: '◄ 中枢星盘',
    rightHint: '',
    consoleYawDeg: 19,
    consolePitchDeg: -6,
  }),
});

export function degToRad(degrees) {
  return (Number(degrees) || 0) * Math.PI / 180;
}

export function radToDeg(radians) {
  return (Number(radians) || 0) * 180 / Math.PI;
}

export function isBridgeHub(screen) {
  return screen === BRIDGE_HUB_SCREEN;
}

export function isBridgeZone(screen) {
  return BRIDGE_ZONES.includes(screen);
}

export function isBridgeArea(screen) {
  return isBridgeHub(screen) || isBridgeZone(screen);
}

export function normalizeBridgeZone(zone, fallback = 'bridge-center') {
  if (isBridgeZone(zone)) return zone;
  if (zone === 'overview' || zone === 'left') return 'bridge-left';
  if (zone === 'fleet' || zone === 'right') return 'bridge-right';
  if (zone === 'center' || zone === 'star-hub') return 'bridge-center';
  return isBridgeZone(fallback) ? fallback : 'bridge-center';
}

export function getBridgeZoneMeta(zone) {
  return ZONE_META[normalizeBridgeZone(zone)];
}

export function bridgeZoneIndex(zone) {
  return getBridgeZoneMeta(zone).index;
}

export function bridgeTrackOffsetPx(zone, paneWidth = 456) {
  const safeWidth = Math.max(1, Number(paneWidth) || 456);
  const index = bridgeZoneIndex(zone);
  return index === 0 ? 0 : -index * safeWidth;
}

export function stepBridgeZone(currentZone, delta = 1, options = {}) {
  const index = bridgeZoneIndex(currentZone);
  const step = delta < 0 ? -1 : 1;
  if (options.wrap) {
    return BRIDGE_ZONES[(index + step + BRIDGE_ZONES.length) % BRIDGE_ZONES.length];
  }
  const nextIndex = Math.max(0, Math.min(BRIDGE_ZONES.length - 1, index + step));
  return BRIDGE_ZONES[nextIndex];
}
