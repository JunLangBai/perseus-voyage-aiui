// Bridge 3-Pane Horizontal Track Navigation Model
// Replaces head-turn yaw locking with comfortable forward-facing pane switching
// driven by smooth horizontal translateX slide transitions.

export const BRIDGE_ZONES = Object.freeze([
  'bridge-left',
  'bridge-center',
  'bridge-right',
]);

export const BRIDGE_CONFIG = Object.freeze({
  transitionMs: 260,
});

const ZONE_META = Object.freeze({
  'bridge-left': Object.freeze({
    id: 'bridge-left',
    index: 0,
    shortLabel: '左舷总览',
    title: '左舷 · 殖民总览',
    leftHint: '',
    rightHint: '中枢星盘 ►',
  }),
  'bridge-center': Object.freeze({
    id: 'bridge-center',
    index: 1,
    shortLabel: '中枢星盘',
    title: '中枢 · 星域指挥',
    leftHint: '◄ 左舷总览',
    rightHint: '右舷舰队 ►',
  }),
  'bridge-right': Object.freeze({
    id: 'bridge-right',
    index: 2,
    shortLabel: '右舷舰队',
    title: '右舷 · 舰队贸易',
    leftHint: '◄ 中枢星盘',
    rightHint: '',
  }),
});

export function degToRad(degrees) {
  return (Number(degrees) || 0) * Math.PI / 180;
}

export function radToDeg(radians) {
  return (Number(radians) || 0) * 180 / Math.PI;
}

export function isBridgeZone(screen) {
  return BRIDGE_ZONES.includes(screen);
}

export function normalizeBridgeZone(zone, fallback = 'bridge-left') {
  if (isBridgeZone(zone)) return zone;
  if (zone === 'overview') return 'bridge-left';
  if (zone === 'fleet') return 'bridge-right';
  if (zone === 'center' || zone === 'star-hub') return 'bridge-center';
  return isBridgeZone(fallback) ? fallback : 'bridge-left';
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
