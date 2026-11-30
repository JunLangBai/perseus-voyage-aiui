// Dual-Sector 2.5D Perspective Holographic Starfield Model
// Splits the 10 Perseus planets into 2 spacious forward-facing 30-degree perspective star tables (5 + 5):
// - Sector 0 (近域星区 · 1-2航段): tide-3, red-sand-9, frost-ring-2, moon-mirror-port, anvil
// - Sector 1 (深空星区 · 3-4航段): star-mesh, red-bastion, white-night-array, zero-boundary-core, heavy-wall-fortress
// Each node carries deterministic 2.5D depth grading (far / mid / near), perspective scale,
// and orbital-plane footprint coordinates for zero-FPS event-driven drop-line & ellipse rendering.

import { FACTIONS, PLANETS } from '../game/content.js';

export const STARFIELD_CONFIG = Object.freeze({
  defaultStageWidth: 456,
  defaultStageHeight: 230,
  nodeWidth: 108,
  nodeHeight: 48,
  transitionMs: 280,
  perspectiveTiltDeg: 30,
  orbitAspectRatio: 0.34,
});

export const STARFIELD_SECTORS = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'inner',
    code: 'SEC-01 · ELEV 30°',
    label: '近域星区 · 1-2航段',
    shortLabel: '近域星区',
    planetIds: Object.freeze([
      'tide-3',
      'red-sand-9',
      'frost-ring-2',
      'moon-mirror-port',
      'anvil',
    ]),
  }),
  Object.freeze({
    index: 1,
    id: 'outer',
    code: 'SEC-02 · DEEP RIM',
    label: '深空星区 · 3-4航段',
    shortLabel: '深空星区',
    planetIds: Object.freeze([
      'star-mesh',
      'red-bastion',
      'white-night-array',
      'zero-boundary-core',
      'heavy-wall-fortress',
    ]),
  }),
]);

// 2.5D perspective slots inside each sector stage [0..1]:
// Distinct spatial formations so switching sectors feels like jumping into a brand-new star region:
// - Sector 0 (Inner Colony Belt): balanced winged X-formation around central orbital hub
// - Sector 1 (Deep Rim Frontline): asymmetric wedge assault formation leading toward Heavy Wall Fortress
const INNER_SLOTS = Object.freeze([
  Object.freeze({
    cx: 0.21,
    cy: 0.19,
    depthLayer: 'far',
    depthIndex: 0,
    depthLabel: '远轨',
    widthFactor: 0.90,
    heightFactor: 0.90,
    elevationPx: 24,
    footprintRx: 14,
  }),
  Object.freeze({
    cx: 0.21,
    cy: 0.69,
    depthLayer: 'near',
    depthIndex: 2,
    depthLabel: '近轨',
    widthFactor: 1.05,
    heightFactor: 1.05,
    elevationPx: 22,
    footprintRx: 20,
  }),
  Object.freeze({
    cx: 0.50,
    cy: 0.44,
    depthLayer: 'mid',
    depthIndex: 1,
    depthLabel: '中轨',
    widthFactor: 1.00,
    heightFactor: 1.00,
    elevationPx: 26,
    footprintRx: 17,
  }),
  Object.freeze({
    cx: 0.79,
    cy: 0.19,
    depthLayer: 'far',
    depthIndex: 0,
    depthLabel: '远轨',
    widthFactor: 0.90,
    heightFactor: 0.90,
    elevationPx: 24,
    footprintRx: 14,
  }),
  Object.freeze({
    cx: 0.79,
    cy: 0.69,
    depthLayer: 'near',
    depthIndex: 2,
    depthLabel: '近轨',
    widthFactor: 1.05,
    heightFactor: 1.05,
    elevationPx: 22,
    footprintRx: 20,
  }),
]);

const OUTER_SLOTS = Object.freeze([
  // star-mesh: left-flank forward relay (mid depth)
  Object.freeze({
    cx: 0.17,
    cy: 0.44,
    depthLayer: 'mid',
    depthIndex: 1,
    depthLabel: '中轨',
    widthFactor: 1.00,
    heightFactor: 1.00,
    elevationPx: 26,
    footprintRx: 17,
  }),
  // red-bastion: upper-center deep outpost (far depth)
  Object.freeze({
    cx: 0.44,
    cy: 0.18,
    depthLayer: 'far',
    depthIndex: 0,
    depthLabel: '远轨',
    widthFactor: 0.90,
    heightFactor: 0.90,
    elevationPx: 24,
    footprintRx: 14,
  }),
  // white-night-array: far-right sentry array (far depth)
  Object.freeze({
    cx: 0.80,
    cy: 0.19,
    depthLayer: 'far',
    depthIndex: 0,
    depthLabel: '远轨',
    widthFactor: 0.90,
    heightFactor: 0.90,
    elevationPx: 24,
    footprintRx: 14,
  }),
  // zero-boundary-core: lower-center abyss core (near depth)
  Object.freeze({
    cx: 0.42,
    cy: 0.70,
    depthLayer: 'near',
    depthIndex: 2,
    depthLabel: '近轨',
    widthFactor: 1.05,
    heightFactor: 1.05,
    elevationPx: 21,
    footprintRx: 20,
  }),
  // heavy-wall-fortress: lower-right citadel focal target (near depth)
  Object.freeze({
    cx: 0.79,
    cy: 0.66,
    depthLayer: 'near',
    depthIndex: 2,
    depthLabel: '近轨',
    widthFactor: 1.05,
    heightFactor: 1.05,
    elevationPx: 24,
    footprintRx: 22,
  }),
]);

const SECTOR_SLOT_SETS = Object.freeze([INNER_SLOTS, OUTER_SLOTS]);

const PLANET_BY_ID = PLANETS.reduce((map, planet) => {
  map[planet.id] = planet;
  return map;
}, {});

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function orderedStarfieldPlanets(planets = PLANETS) {
  const orderedIds = STARFIELD_SECTORS.flatMap((sector) => sector.planetIds);
  const byId = new Map(planets.map((planet) => [planet.id, planet]));
  const result = [];
  for (const id of orderedIds) {
    if (byId.has(id)) {
      result.push(byId.get(id));
      byId.delete(id);
    }
  }
  for (const leftover of byId.values()) {
    result.push(leftover);
  }
  return result;
}

export function normalizeSectorIndex(sectorIndex) {
  return Number(sectorIndex) === 1 ? 1 : 0;
}

export function planetSectorIndex(planetId) {
  for (const sector of STARFIELD_SECTORS) {
    if (sector.planetIds.includes(planetId)) return sector.index;
  }
  return 0;
}

export function sectorPlanets(sectorIndex, planets = PLANETS) {
  const sector = STARFIELD_SECTORS[normalizeSectorIndex(sectorIndex)];
  const byId = new Map(planets.map((planet) => [planet.id, planet]));
  return sector.planetIds
    .map((id) => byId.get(id) || PLANET_BY_ID[id])
    .filter(Boolean);
}

export function starfieldTrackOffsetPx(sectorIndex, stageWidth = STARFIELD_CONFIG.defaultStageWidth) {
  const safeWidth = Math.max(1, Number(stageWidth) || STARFIELD_CONFIG.defaultStageWidth);
  const index = normalizeSectorIndex(sectorIndex);
  return index === 0 ? 0 : -index * safeWidth;
}

export function nextRecommendedPlanet(gameState, planets = PLANETS) {
  if (!gameState || !gameState.planets) return planets[0] || null;
  const candidates = planets
    .filter((planet) => gameState.planets[planet.id]?.owner !== 'player')
    .sort((left, right) => {
      const lTier = left.tier || left.page || 1;
      const rTier = right.tier || right.page || 1;
      if (lTier !== rTier) return lTier - rTier;
      return (left.recommended || 0) - (right.recommended || 0);
    });
  return candidates[0] || null;
}

function ownerShortLabel(owner) {
  if (owner === 'player') return '己方';
  if (owner === 'unowned') return '无阵营';
  return FACTIONS[owner] ? FACTIONS[owner].shortName : '未知';
}

function planetBriefMeta(planet, planetState, isGazeMode) {
  const actionCue = isGazeMode ? '停留进入' : '单击进入';
  const isOwned = planetState?.owner === 'player';
  if (isOwned) {
    return {
      statusTag: '己方',
      symbol: '●',
      holoShape: 'colony-ring',
      holoIcon: '/assets/icons/iso-planet-owned.png',
      shapeClass: 'owned-solid',
      shortTag: `稳${Math.round(planetState.stability)}`,
      cardSummary: `▶ ${planet.name} · 己方殖民地 · 稳定 ${Math.round(planetState.stability)} · [${actionCue}]`,
    };
  }
  if (planet.originOwner === 'unowned') {
    return {
      statusTag: '殖民',
      symbol: planet.spatial?.symbol || '◇',
      holoShape: 'crystal-octa',
      holoIcon: '/assets/icons/iso-planet-unowned.png',
      shapeClass: planet.spatial?.shape || 'dotted-ring',
      shortTag: `殖${planet.colonizationShips}`,
      cardSummary: `▶ ${planet.name} · 无阵营 · 需殖民 ${planet.colonizationShips} 舰 · [${actionCue}]`,
    };
  }
  const ownerKey = planetState?.owner || planet.originOwner;
  const factionName = ownerShortLabel(ownerKey);
  const isHeavyWall = ownerKey === 'heavyWall';
  return {
    statusTag: '敌对',
    symbol: planet.spatial?.symbol || '◈',
    holoShape: isHeavyWall ? 'heavywall-prism' : 'starcore-orb',
    holoIcon: isHeavyWall
      ? '/assets/icons/iso-planet-prism.png'
      : '/assets/icons/iso-planet-ring.png',
    shapeClass: planet.spatial?.shape || 'dashed-ring',
    shortTag: `荐${planet.recommended}`,
    cardSummary: `▶ ${planet.name} · ${factionName}(敌对) · 推荐 ${planet.recommended} 舰 · [${actionCue}]`,
  };
}

function buildSectorNodes(gameState, sectorIndex, options = {}) {
  const stageWidth = Math.max(240, Number(options.stageWidth) || STARFIELD_CONFIG.defaultStageWidth);
  const stageHeight = Math.max(150, Number(options.stageHeight) || STARFIELD_CONFIG.defaultStageHeight);
  const baseNodeW = Math.min(STARFIELD_CONFIG.nodeWidth, Math.floor(stageWidth * 0.255));
  const baseNodeH = Math.min(STARFIELD_CONFIG.nodeHeight, Math.floor(stageHeight * 0.22));
  const marginX = 6;
  const marginY = 6;
  const bottomFootprintReserve = Math.min(24, Math.max(14, Math.round(stageHeight * 0.10)));
  const focusedPlanetId = options.focusedPlanetId || '';
  const isGazeMode = Boolean(options.isGazeMode);
  const recommended = options.recommendedPlanet !== undefined
    ? options.recommendedPlanet
    : nextRecommendedPlanet(gameState, PLANETS);

  const slots = SECTOR_SLOT_SETS[normalizeSectorIndex(sectorIndex)] || INNER_SLOTS;
  const list = sectorPlanets(sectorIndex, options.planets || PLANETS);
  return list.map((planet, idx) => {
    const slot = slots[idx] || {
      cx: 0.5,
      cy: 0.5,
      depthLayer: 'mid',
      depthIndex: 1,
      depthLabel: '中轨',
      widthFactor: 1,
      heightFactor: 1,
      elevationPx: 22,
      footprintRx: 17,
    };
    const nodeW = Math.max(82, Math.round(baseNodeW * slot.widthFactor));
    const nodeH = Math.max(36, Math.round(baseNodeH * slot.heightFactor));
    const x = Math.round(clamp(slot.cx * stageWidth - nodeW * 0.5, marginX, stageWidth - nodeW - marginX));
    const maxY = Math.max(marginY, stageHeight - nodeH - bottomFootprintReserve);
    const y = Math.round(clamp(slot.cy * (stageHeight - bottomFootprintReserve * 0.5) - nodeH * 0.5, marginY, maxY));

    const centerX = Math.round(x + nodeW * 0.5);
    const bottomY = y + nodeH;
    const scaledElev = Math.round(slot.elevationPx * clamp(stageHeight / STARFIELD_CONFIG.defaultStageHeight, 0.62, 1.15));
    const footprintX = centerX;
    const footprintY = Math.round(clamp(bottomY + scaledElev, bottomY + 10, stageHeight - 7));
    const elevationPx = Math.max(8, footprintY - bottomY);
    const footprintRx = Math.round(slot.footprintRx * clamp(stageWidth / STARFIELD_CONFIG.defaultStageWidth, 0.78, 1.12));
    const footprintRy = Math.max(4, Math.round(footprintRx * STARFIELD_CONFIG.orbitAspectRatio));

    const planetState = gameState?.planets?.[planet.id] || {
      owner: planet.originOwner,
      stability: planet.stability,
      research: planet.research,
    };
    const brief = planetBriefMeta(planet, planetState, isGazeMode);
    const isOwned = planetState.owner === 'player';
    const isEnemy = Boolean(planet.hostile) && !isOwned;
    const isRecommended = Boolean(recommended && recommended.id === planet.id);
    const focused = focusedPlanetId === planet.id;
    const baseClasses = ['star-node', brief.shapeClass, `depth-${slot.depthLayer}`];
    if (isOwned) baseClasses.push('owned');
    if (isRecommended) baseClasses.push('recommended');
    const classes = focused ? [...baseClasses, 'focused'] : baseClasses;

    return {
      id: planet.id,
      focusId: `star-planet-${planet.id}`,
      name: planet.name,
      tier: planet.tier || planet.page || 1,
      sectorIndex,
      x,
      y,
      width: nodeW,
      height: nodeH,
      centerX,
      bottomY,
      footprintX,
      footprintY,
      footprintRx,
      footprintRy,
      elevationPx,
      depthLayer: slot.depthLayer,
      depthIndex: slot.depthIndex,
      depthLabel: slot.depthLabel,
      depthScale: slot.widthFactor,
      holoShape: brief.holoShape,
      holoIcon: brief.holoIcon,
      boxStyle: `left: ${x}px; top: ${y}px; width: ${nodeW}px; height: ${nodeH}px;`,
      isOwned,
      isEnemy,
      isRecommended,
      focused,
      symbol: brief.symbol,
      statusTag: brief.statusTag,
      shortTag: brief.shortTag,
      shapeClass: brief.shapeClass,
      cardSummary: brief.cardSummary,
      baseNodeClass: baseClasses.join(' '),
      nodeClass: classes.join(' '),
    };
  });
}

export function buildStarfieldModel(gameState, options = {}) {
  const sectorIndex = normalizeSectorIndex(options.sectorIndex);
  const stageWidth = Math.max(240, Number(options.stageWidth) || STARFIELD_CONFIG.defaultStageWidth);
  const stageHeight = Math.max(150, Number(options.stageHeight) || STARFIELD_CONFIG.defaultStageHeight);
  const focusedPlanetId = options.focusedPlanetId || '';
  const isGazeMode = Boolean(options.isGazeMode);
  const recommended = options.recommendedPlanet !== undefined
    ? options.recommendedPlanet
    : nextRecommendedPlanet(gameState, PLANETS);

  const innerNodes = buildSectorNodes(gameState, 0, {
    ...options,
    stageWidth,
    stageHeight,
    focusedPlanetId,
    isGazeMode,
    recommendedPlanet: recommended,
  });
  const outerNodes = buildSectorNodes(gameState, 1, {
    ...options,
    stageWidth,
    stageHeight,
    focusedPlanetId,
    isGazeMode,
    recommendedPlanet: recommended,
  });

  const activeNodes = sectorIndex === 0 ? innerNodes : outerNodes;
  const focusedNode = activeNodes.find((node) => node.id === focusedPlanetId) || null;

  let targetCardLine = '';
  if (focusedNode) {
    targetCardLine = focusedNode.cardSummary;
  } else if (recommended) {
    const recSector = STARFIELD_SECTORS[planetSectorIndex(recommended.id)];
    const recReq = recommended.originOwner === 'unowned'
      ? `需殖民${recommended.colonizationShips}舰`
      : `推荐${recommended.recommended}舰`;
    const cue = isGazeMode ? '瞄准星体停留进入' : '上下滑选星单击进入';
    targetCardLine = `推荐目标：${recommended.name}（${recSector.shortLabel}·${recReq}）· ${cue}`;
  } else {
    targetCardLine = isGazeMode
      ? '全部 10 星已接管 · 瞄准任意星体停留查看详情'
      : '全部 10 星已接管 · 上下滑选择任意星体查看详情';
  }

  return {
    sectorIndex,
    sectorCode: STARFIELD_SECTORS[sectorIndex].code,
    sectorLabel: STARFIELD_SECTORS[sectorIndex].label,
    stageWidth,
    stageHeight,
    trackWidth: stageWidth * 2,
    trackOffsetX: starfieldTrackOffsetPx(sectorIndex, stageWidth),
    innerNodes,
    outerNodes,
    activeNodes,
    focusedPlanetId: focusedNode ? focusedNode.id : '',
    focusedPlanetName: focusedNode ? focusedNode.name : '',
    targetCardLine,
    recommendedPlanetId: recommended ? recommended.id : '',
    recommendedSectorIndex: recommended ? planetSectorIndex(recommended.id) : 0,
  };
}
