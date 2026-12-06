// Shared View-Model Builders for AIUI Page and Rokid Glasses Hardware Preview
// Supports strict separation between Gaze Control Mode and Temple Control Mode,
// smooth horizontal slide offsets for Bridge (3 panes) & Starfield (2 sectors),
// and pixel-exact viewport sizing shared with ui/gaze-layout.js.

import * as Game from '../game/engine.js';
import {
  FACTIONS,
  PLANETS,
  RESOURCE_LABELS,
  RESOURCE_SHORT_LABELS,
  TUTORIAL_SLIDES,
  VOICE_COMMAND_PAGES,
} from '../game/content.js';
import {
  BRIDGE_ZONES,
  bridgeTrackOffsetPx,
  getBridgeZoneMeta,
  isBridgeHub,
  isBridgeZone,
} from '../interaction/bridge-spatial.js';
import {
  buildStarfieldModel,
  nextRecommendedPlanet,
  normalizeSectorIndex,
  STARFIELD_SECTORS,
} from '../interaction/starfield.js';
import {
  computeFrameGeometry,
  DEFAULT_VIEWPORT,
  LAYOUT_METRICS,
} from './gaze-layout.js';

export const PLANET_BY_ID = PLANETS.reduce((catalog, planet) => {
  catalog[planet.id] = planet;
  return catalog;
}, {});

export const TIER_LABELS = Object.freeze({
  1: '1航段 · 殖民区',
  2: '2航段 · 前哨带',
  3: '3航段 · 深空带',
  4: '4航段 · 最终要塞',
});

export const TTS_MODE_LABELS = Object.freeze({
  critical: '仅关键',
  full: '完整',
  off: '关闭',
});

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function resourceLabel(key) {
  return RESOURCE_LABELS[key] || key;
}

export function outputLine(planet) {
  return `${RESOURCE_SHORT_LABELS.population}+${planet.output.population} ${RESOURCE_SHORT_LABELS.energy}+${planet.output.energy} ${RESOURCE_SHORT_LABELS.alloy}+${planet.output.alloy}`;
}

export function formatUpkeep(upkeep) {
  return `人-${upkeep.population} / 能-${upkeep.energy} / 合-${upkeep.alloy}`;
}

export function ownerLabel(owner) {
  if (owner === 'player') return '己方';
  if (owner === 'unowned') return '无阵营';
  return FACTIONS[owner] ? FACTIONS[owner].shortName : '未知';
}

export function screenLayer(screen) {
  if (isBridgeHub(screen)) return 'console';
  if (isBridgeZone(screen)) return 'bridge';
  if (screen === 'starfield') return 'starfield';
  return 'panel';
}

export function firstNextTarget(state) {
  return nextRecommendedPlanet(state, PLANETS);
}

export function resolveControlMode(state) {
  const settings = state?.settings;
  if (settings?.controlMode === 'gaze') return 'gaze';
  if (settings?.controlMode === 'temple') return 'temple';
  if (settings?.spatialMode === 'spatial') return 'gaze';
  if (settings?.spatialMode === 'temple') return 'temple';
  if (settings?.gazeControlEnabled !== undefined) {
    return settings.gazeControlEnabled ? 'gaze' : 'temple';
  }
  return 'temple';
}

export function planetModel(planet, state) {
  const planetState = state.planets[planet.id];
  const isOwned = planetState.owner === 'player';
  const upkeep = isOwned ? Game.getColonyUpkeepRate(planetState.stability) : null;
  const tier = planet.tier || planet.page || 1;
  return {
    id: planet.id,
    name: planet.name,
    page: tier,
    tier,
    tierLabel: TIER_LABELS[tier] || '星区',
    owner: ownerLabel(planetState.owner),
    marker: isOwned ? '控制' : planet.hostile ? '敌对' : '殖民',
    symbol: isOwned ? '●' : (planet.spatial?.symbol || '◈'),
    output: outputLine(planet),
    outputPopulation: planet.output.population,
    outputEnergy: planet.output.energy,
    outputAlloy: planet.output.alloy,
    flavor: planet.flavor,
    stability: Math.round(planetState.stability),
    upkeepLabel: upkeep
      ? state.settings.colonyUpkeepEnabled
        ? `人-${upkeep.rounded.population} 能-${upkeep.rounded.energy} 合-${upkeep.rounded.alloy}`
        : '已关闭'
      : '',
    upkeepMeta: upkeep ? `x${upkeep.multiplier.toFixed(2)}` : '',
    researchValue: planetState.research,
    recommended: planet.recommended,
    recommendedLabel: planet.colonizationShips
      ? isOwned
        ? '已接入'
        : String(planet.colonizationShips)
      : planet.recommended
        ? String(planet.recommended)
        : '—',
    requirementLabel: planet.colonizationShips
      ? isOwned
        ? '殖民状态'
        : '殖民需求'
      : '推荐投入',
    isOwned,
    isEnemy: Boolean(planet.hostile) && !isOwned,
    canColonize: planet.originOwner === 'unowned' && !isOwned,
    canReturn: isOwned && planet.originOwner !== 'unowned',
    rowClass: isOwned ? 'planet-button owned' : 'planet-button',
  };
}

export function resultModel(result, state) {
  if (!result) return null;
  const target = PLANET_BY_ID[result.targetId];
  const ownedCount = Game.getOwnedPlanets(state).length;
  const isColonize = result.kind === 'colonize';
  return {
    kind: isColonize ? 'colonize' : 'battle',
    headerTitle: isColonize ? '殖民结算' : '远征结算',
    title: result.title,
    wonLabel: isColonize
      ? (result.won ? '殖民成功' : '殖民失败')
      : (result.won ? '占领成功' : '远征失败'),
    text: result.text,
    targetName: result.targetName,
    investment: result.investment,
    recommended: result.recommended,
    lostShips: result.lostShips,
    availableShips: result.availableShips,
    output: target ? outputLine(target) : '',
    outputText: result.won && target ? outputLine(target) : '未接入',
    ownedCount,
    objective: ownedCount >= 10
      ? '十星区已全部接管'
      : result.won
        ? '新殖民地已接入产出网络'
        : '修复舰队后继续推进',
    stageClass: result.cgType,
  };
}

export function optionModels(event, selectedIndex) {
  if (!event) return [];
  return event.options.map((option, index) => ({
    index,
    ordinal: index === 0 ? '选一' : '选二',
    label: option.label,
    preview: option.preview,
    className: index === selectedIndex ? 'choice-button selected' : 'choice-button',
  }));
}

export function buildTravelData(state, expedition, now) {
  if (!expedition) return null;
  const target = PLANET_BY_ID[expedition.targetId];
  const owned = Game.getOwnedPlanets(state);
  const fromTier = owned.length ? Math.max(...owned.map((planet) => planet.tier || planet.page || 1)) : 1;
  const toTier = target.tier || target.page || 1;
  const total = Math.max(1000, expedition.arrivedAt - expedition.startedAt);
  const elapsed = clamp(now - expedition.startedAt, 0, total);
  const remaining = Math.max(0, expedition.arrivedAt - now);
  return {
    fromTier,
    toTier,
    fromPage: fromTier,
    toPage: toTier,
    fromLabel: TIER_LABELS[fromTier] || `${fromTier}航段`,
    toLabel: `${toTier}航段 · ${target.name}`,
    targetName: target.name,
    seconds: expedition.durationSeconds,
    secondsLeft: Math.ceil(remaining / 1000),
    progress: Math.round((elapsed / total) * 100),
  };
}

export function buildInvestmentView(state, planetId, rawInvestment) {
  const target = PLANET_BY_ID[planetId];
  if (!state || !target) return null;
  const max = Game.getMaxInvestment(state);
  const investment = clamp(Number(rawInvestment) || 0, 0, max);
  const winChance = Game.getEstimatedWinChance(target, investment);
  const danger = max <= 0
    ? '[!] 当前无可用出征资源或舰船'
    : winChance === 0
      ? '[!] 投入低于最低建议，远征几乎没有胜算'
      : winChance === 50
        ? '[~] 势均力敌，预计胜负各半'
        : winChance < 50
          ? `[~] 当前投入偏低，预计胜率 ${winChance}%`
          : `[+] 当前投入占优，预计胜率 ${winChance}%`;

  return {
    investment,
    investmentMax: max,
    expeditionDanger: danger,
    expeditionWinChance: winChance,
  };
}

export function buildPageViewModel(state, ui, focus, now = Date.now()) {
  const screen = ui.screen || 'boot';
  const layer = screenLayer(screen);
  const viewport = {
    width: Number(ui.canvasWidth) || DEFAULT_VIEWPORT.width,
    height: Number(ui.canvasHeight) || DEFAULT_VIEWPORT.height,
  };
  const frame = computeFrameGeometry(screen, viewport);

  const controlMode = resolveControlMode(state);
  const gazeFallback = Boolean(controlMode === 'gaze' && ui.gazeFallback);
  const tempTempleActive = Boolean(controlMode === 'gaze' && !gazeFallback && ui.tempTempleActive);
  const gazeStarting = Boolean(
    controlMode === 'gaze' && ui.gazeStarting && !ui.gazeActive && !gazeFallback && !tempTempleActive,
  );
  const isGazeControl = controlMode === 'gaze' && !gazeFallback && !tempTempleActive;
  const isTempleControl = !isGazeControl;
  const gazeActive = Boolean(isGazeControl && ui.gazeActive);

  const ttsMode = state.settings?.ttsMode || 'critical';
  const focusedTargetId = isGazeControl
    ? (ui.gazeFocusId || '')
    : (focus?.target ? focus.target.id : '');

  const claimWindow = Game.getClaimWindow(state, now);
  const autoHarvestStatus = claimWindow.ready
    ? '可结算产出等待自动入库'
    : `${Math.max(1, Math.ceil(claimWindow.nextClaimMs / 1000))} 秒后自动收获`;
  const colonyUpkeep = Game.getProjectedColonyUpkeep(state, Game.CYCLE_MS);
  const colonyUpkeepLine = colonyUpkeep.enabled
    ? `日常维持 ${formatUpkeep(colonyUpkeep.rounded)}`
    : '日常维持已关闭 · 可在菜单开启';
  const highestResearch = Game.getHighestResearch(state);
  const available = Game.getAvailableShips(state);
  const nextTarget = firstNextTarget(state);
  const ownedCount = Game.getOwnedPlanets(state).length;
  const buildCost = Game.getBuildCost(state);
  const repairCost = Game.getRepairCost(state);
  const selectedPlanetDef = PLANET_BY_ID[ui.selectedPlanetId] || null;
  const colonizePlanetDef = ui.colonizeTarget
    ? PLANET_BY_ID[ui.colonizeTarget.id] || null
    : null;
  const expeditionPlanetDef = ui.expeditionTarget
    ? PLANET_BY_ID[ui.expeditionTarget.id] || null
    : null;
  const activeEvent = state.pendingEvents.find((event) => event.id === ui.activeEventId) || null;
  const travelData = state.fleet.expedition
    ? buildTravelData(state, state.fleet.expedition, now)
    : ui.travelData || null;

  const resourceItems = [
    { key: 'population', label: RESOURCE_LABELS.population, icon: '/assets/icons/iso-population.png', value: String(state.resources.population), className: 'resource-value' },
    { key: 'energy', label: RESOURCE_LABELS.energy, icon: '/assets/icons/iso-energy.png', value: String(state.resources.energy), className: 'resource-value' },
    { key: 'alloy', label: RESOURCE_LABELS.alloy, icon: '/assets/icons/iso-alloy.png', value: String(state.resources.alloy), className: 'resource-value' },
    {
      key: 'ships',
      label: RESOURCE_LABELS.ships,
      icon: '/assets/icons/iso-ships.png',
      value: state.fleet.damaged > 0 ? `${available}/${state.resources.ships}` : String(available),
      className: state.fleet.damaged > 0 ? 'resource-value warning' : 'resource-value',
    },
  ];

  const openingPlanets = PLANETS
    .filter((planet) => (planet.tier || planet.page) === 1)
    .map((planet, index) => {
      const model = planetModel(planet, state);
      const focusId = `opening-${planet.id}`;
      return {
        ...model,
        ordinal: `0${index + 1}`,
        outputs: outputLine(planet),
        focusId,
        baseClass: 'opening-row',
        rowClass: focusedTargetId === focusId ? 'opening-row focused' : 'opening-row',
      };
    });

  const bridgeMeta = isBridgeZone(screen) ? getBridgeZoneMeta(screen) : null;
  const bridgeTabs = [
    ...BRIDGE_ZONES.map((zoneId) => {
      const meta = getBridgeZoneMeta(zoneId);
      const focusId = `bridge-tab-${zoneId}`;
      const isActive = screen === zoneId;
      const isFocused = focusedTargetId === focusId;
      const baseClasses = ['bridge-tab'];
      if (isActive) baseClasses.push('active');
      const classes = isFocused ? [...baseClasses, 'focused'] : baseClasses;
      return {
        id: zoneId,
        focusId,
        label: meta.shortLabel,
        active: isActive,
        isMenu: false,
        baseClass: baseClasses.join(' '),
        className: classes.join(' '),
      };
    }),
    {
      id: 'menu',
      focusId: 'bridge-tab-menu',
      label: '菜单',
      active: false,
      isMenu: true,
      baseClass: 'bridge-tab bridge-tab-menu',
      className: focusedTargetId === 'bridge-tab-menu' ? 'bridge-tab bridge-tab-menu focused' : 'bridge-tab bridge-tab-menu',
    },
  ];

  // Dual-sector Starfield View Model
  const starfieldSector = normalizeSectorIndex(ui.starfieldSector);
  const starfieldStageW = frame.viewportRect.width;
  const starfieldStageH = Math.max(
    150,
    frame.viewportRect.height - LAYOUT_METRICS.screenPadBottom - 4 - 34 - 6 - 30 - 6,
  );
  const focusedPlanetId = focusedTargetId.startsWith('star-planet-')
    ? focusedTargetId.replace(/^star-planet-/, '')
    : '';
  const starfield = screen === 'starfield'
    ? buildStarfieldModel(state, {
      sectorIndex: starfieldSector,
      stageWidth: starfieldStageW,
      stageHeight: starfieldStageH,
      focusedPlanetId,
      isGazeMode: isGazeControl,
      recommendedPlanet: nextTarget,
    })
    : null;

  const mailEvents = state.pendingEvents.map((event, index) => {
    const isAlarm = Boolean(event.alarm || event.templateId === 'lost-freighter');
    const baseClass = isAlarm ? 'mail-row alarm' : 'mail-row';
    const focusId = `mail-row-${event.id}`;
    return {
      id: event.id,
      index: isAlarm ? '[!]' : `0${index + 1}`,
      title: event.title,
      source: event.source,
      sourceLine: event.planetId && PLANET_BY_ID[event.planetId]
        ? `${event.source} / ${PLANET_BY_ID[event.planetId].name}`
        : event.source,
      focusId,
      baseClass,
      rowClass: focusedTargetId === focusId ? `${baseClass} focused` : baseClass,
    };
  });

  const tradeOffers = Game.TRADE_OFFERS.map((offer) => {
    const quote = Game.getTradeQuote(state, offer.id);
    const focusId = `trade-offer-${offer.id}`;
    return {
      id: offer.id,
      name: offer.name,
      faction: FACTIONS[offer.faction].shortName,
      meta: `好感加成 ${Math.round((1 - quote.factor) * 100)}%`,
      price: `${resourceLabel(offer.give.resource)} ${quote.required} → ${resourceLabel(offer.receive.resource)} ${offer.receive.amount}`,
      focusId,
      baseClass: 'trade-row',
      rowClass: focusedTargetId === focusId ? 'trade-row focused' : 'trade-row',
    };
  });

  const eventOptions = optionModels(activeEvent, ui.selectedOptionIndex).map((option) => {
    const focusId = `mail-option-${option.index}`;
    return {
      ...option,
      focusId,
      baseClass: option.className,
      className: focusedTargetId === focusId ? `${option.className} focused` : option.className,
    };
  });

  const tutorialTotal = TUTORIAL_SLIDES.length;
  const tutorialIndex = clamp(Math.floor(Number(ui.tutorialIndex) || 0), 0, tutorialTotal - 1);
  const tutorialSlide = TUTORIAL_SLIDES[tutorialIndex] || TUTORIAL_SLIDES[0];
  const tutorialIsLast = tutorialIndex >= tutorialTotal - 1;
  const tutorialIsControlSlide = tutorialSlide?.id === 'controls';
  const tutorialFromMenu = Boolean(ui.tutorialFromMenu);
  const tutorialNextLabel = tutorialIsLast
    ? (tutorialFromMenu ? '完成教程' : '开始远征')
    : `下一张 (${tutorialIndex + 1}/${tutorialTotal})`;
  const tutorialTempleLabel = controlMode === 'temple' ? '● 镜腿操控 [当前]' : '○ 镜腿操控（默认）';
  const tutorialGazeLabel = controlMode === 'gaze' ? '● 视线控制 [当前]' : '○ 视线控制';
  const tutorialStageHeight = Math.max(
    150,
    frame.viewportRect.height
      - LAYOUT_METRICS.screenPadTop
      - LAYOUT_METRICS.screenPadBottom
      - LAYOUT_METRICS.bottomActionHeight
      - LAYOUT_METRICS.smallGap
      - (tutorialIsControlSlide ? (LAYOUT_METRICS.tutorialModeRowHeight + LAYOUT_METRICS.smallGap) : 0),
  );

  // Control Bar Text (strict mode separation)
  let controlPrefix = '镜腿';
  let controlHelp = isBridgeHub(screen)
    ? '上下滑选面板 · 单击展开 · 双击返回菜单'
    : screen === 'tutorial'
      ? (tutorialIndex > 0
        ? (tutorialIsControlSlide
          ? '上下滑选方式 · 单击选定 · 双击返回上页'
          : '上下滑切焦 · 单击下一张 · 双击返回上页')
        : '上下滑切焦 · 单击下一张 · 双击返回')
      : '上下滑选焦 · 单击确认 · 双击返回';
  let focusTargetLabel = focus?.target ? focus.target.label : '等待操作';
  let focusPosition = focus?.target ? `${focus.index + 1}/${focus.targets.length}` : `0/${focus?.targets?.length || 0}`;

  if (isGazeControl) {
    if (gazeStarting) {
      controlPrefix = '校准';
      controlHelp = '正在启动姿态传感器...';
      focusTargetLabel = '等待传感器读数';
      focusPosition = '视线';
    } else if (isBridgeHub(screen)) {
      controlPrefix = '空间';
      controlHelp = '环视星轨舰桥 · 瞄准星盘/翼台/顶舱展开';
      focusTargetLabel = ui.gazeFocusLabel || '转头瞄准星盘、翼台或顶舱入口';
      focusPosition = focusedTargetId ? '锁定' : '环视';
    } else if (screen === 'tutorial') {
      controlPrefix = '教程';
      controlHelp = tutorialIsControlSlide
        ? '注视下方选择方式或下一张继续'
        : '注视下方按钮切换或全部跳过';
      focusTargetLabel = ui.gazeFocusLabel || (tutorialIsControlSlide
        ? '注视下方选「镜腿/视线」或「下一张」'
        : '注视「下一张」继续或「全部跳过」');
      focusPosition = focusedTargetId ? '锁定' : '待瞄';
    } else {
      controlPrefix = '视线';
      controlHelp = isBridgeZone(screen)
        ? '面板已固定 · 注视按钮操作或返回控制台'
        : '转头瞄准目标 · 停留一圈确认';
      focusTargetLabel = ui.gazeFocusLabel || '移动视线瞄准按钮或页签';
      focusPosition = focusedTargetId ? '锁定' : '待瞄';
    }
  } else if (tempTempleActive) {
    controlPrefix = '临镜';
    controlHelp = '临时镜腿 · 30秒无操作回视觉专注';
  } else if (gazeFallback) {
    controlPrefix = '降级';
    controlHelp = '传感器不可用 · 上下滑选焦 · 单击确认 · 双击返回';
  }

  const voiceCommandPageCount = VOICE_COMMAND_PAGES.length;
  const rawVoicePage = Math.floor(Number(ui.voiceCommandPageIndex) || 0);
  const voiceCommandPageIndex = ((rawVoicePage % voiceCommandPageCount) + voiceCommandPageCount) % voiceCommandPageCount;
  const voiceCommandPage = VOICE_COMMAND_PAGES[voiceCommandPageIndex] || VOICE_COMMAND_PAGES[0];

  const nextObjectiveTitle = nextTarget ? nextTarget.name : '十星全部接管';
  const nextObjectiveMeta = nextTarget
    ? nextTarget.colonizationShips
      ? `${TIER_LABELS[nextTarget.tier || 1]} · 需殖民 ${nextTarget.colonizationShips} 舰`
      : `${TIER_LABELS[nextTarget.tier || 2]} · ${ownerLabel(nextTarget.originOwner)} · 推荐 ${nextTarget.recommended}`
    : '英仙座星区已完成统一';

  const menuControlLabel = `操控模式：${controlMode === 'gaze' ? '视线控制' : '镜腿操控'}`;

  return {
    layer,
    isBridgeHub: frame.chrome.isBridgeHub,
    isBridge: frame.chrome.isBridge,
    isStarfield: screen === 'starfield',
    controlMode,
    isGazeControl,
    isTempleControl,
    tempTempleActive,
    gazeActive,
    gazeFallback,
    gazeControlEnabled: controlMode === 'gaze',
    spatialEnabled: controlMode === 'gaze',
    spatialActive: gazeActive,
    gazeMode: gazeActive,
    showGazeCanvas: isGazeControl && !frame.chrome.isBridgeHub && screen !== 'boot' && screen !== 'battle',
    canvasWidth: frame.width,
    canvasHeight: frame.height,
    viewportWidth: frame.viewportRect.width,
    viewportHeight: frame.viewportRect.height,
    bridgeTrackWidth: frame.viewportRect.width * 3,
    bridgeTrackX: isBridgeZone(screen) ? bridgeTrackOffsetPx(screen, frame.viewportRect.width) : 0,
    ttsMode,
    ttsModeLabel: TTS_MODE_LABELS[ttsMode] || '仅关键',
    voiceListening: Boolean(ui.voiceListening),
    ttsSpeaking: Boolean(ui.ttsSpeaking),
    showTicker: frame.chrome.showTicker,
    showResources: frame.chrome.showResources,
    showBridgeTabs: frame.chrome.showBridgeTabs,
    showControlBar: frame.chrome.showControlBar,
    bridgeTitle: bridgeMeta ? bridgeMeta.title : '',
    bridgeLeftHint: bridgeMeta ? bridgeMeta.leftHint : '',
    bridgeRightHint: bridgeMeta ? bridgeMeta.rightHint : '',
    bridgeTabs,
    menuStarted: state.started,
    menuOwned: ownedCount,
    menuShips: available,
    menuStatus: state.started
      ? `已控制 ${ownedCount}/10 行星 · 舰队 ${available}`
      : '等待建立第一座殖民地',
    menuPrimaryLabel: state.started ? '继续远征' : '选择初始殖民地',
    menuUpkeepLabel: `殖民地维持：${state.settings.colonyUpkeepEnabled ? '开启' : '关闭'}`,
    menuControlLabel,
    menuSpatialLabel: menuControlLabel,
    menuGazeLabel: menuControlLabel,
    menuTtsLabel: `语音播报：${TTS_MODE_LABELS[ttsMode] || '仅关键'}`,
    menuRestartLabel: ui.resetArmed ? '再次确认新远征' : '开始新远征',
    resourceItems,
    resPopulation: String(state.resources.population),
    resEnergy: String(state.resources.energy),
    resAlloy: String(state.resources.alloy),
    resShips: state.fleet.damaged > 0 ? `${available}/${state.resources.ships}` : String(available),
    resShipsWarning: state.fleet.damaged > 0,
    claimReady: claimWindow.ready,
    autoHarvestStatus,
    colonyUpkeepEnabled: Boolean(state.settings.colonyUpkeepEnabled),
    colonyUpkeepLine,
    totalOwned: ownedCount,
    nextObjective: nextTarget
      ? nextTarget.colonizationShips
        ? `${nextTarget.name} / 殖民`
        : `${nextTarget.name} / 敌对`
      : '星区已接管',
    nextObjectiveTitle,
    nextObjectiveMeta,
    mailPending: state.pendingEvents.length,
    availableShips: available,
    totalShips: state.resources.ships,
    damagedShips: state.fleet.damaged,
    fleetDamageLabel: state.resources.ships === 0
      ? '无可用舰船'
      : state.fleet.damaged > 0
        ? `战损 ${state.fleet.damaged}`
        : '舰队完好',
    researchValue: highestResearch,
    researchCostLabel: `x${Game.getResearchCostFactor(state).toFixed(2)}`,
    buildCostLine: `人 ${buildCost.population} / 能 ${buildCost.energy} / 合 ${buildCost.alloy}`,
    repairCostLine: `人 ${repairCost.population} / 能 ${repairCost.energy} / 合 ${repairCost.alloy}`,
    maintenanceText: state.fleet.maintenanceOverdue
      ? '[!] 维持资源不足，建造与维修已锁定'
      : '[+] 维持正常：建造与维修可用',
    maintenanceWarning: state.fleet.maintenanceOverdue,
    relationLine: `海帕 ${state.relations.starCore} / 陆巡 ${state.relations.heavyWall}`,
    relationStarCore: state.relations.starCore,
    relationHeavyWall: state.relations.heavyWall,
    activeNav: screen,
    controlPrefix,
    controlHelp,
    focusTargetId: focusedTargetId,
    focusTargetLabel,
    focusPosition,
    reticleLocked: Boolean(focusedTargetId),
    starfieldSector,
    starfieldSectorLabels: [STARFIELD_SECTORS[0].label, STARFIELD_SECTORS[1].label],
    starfieldStageWidth: starfield ? starfield.stageWidth : starfieldStageW,
    starfieldStageHeight: starfield ? starfield.stageHeight : starfieldStageH,
    starfieldTrackWidth: starfield ? starfield.trackWidth : starfieldStageW * 2,
    starfieldTrackX: starfield ? starfield.trackOffsetX : 0,
    starfieldInnerNodes: starfield ? starfield.innerNodes : [],
    starfieldOuterNodes: starfield ? starfield.outerNodes : [],
    starfieldTargetCard: starfield ? starfield.targetCardLine : '',
    starfieldRecommendedId: starfield ? starfield.recommendedPlanetId : '',
    focusedPlanetId,
    openingPlanets,
    mailEvents,
    activeEvent: activeEvent
      ? {
        ...activeEvent,
        displayBody: activeEvent.shortBody || activeEvent.body,
      }
      : null,
    eventOptions,
    selectedPlanet: selectedPlanetDef ? planetModel(selectedPlanetDef, state) : null,
    colonizeTarget: colonizePlanetDef ? planetModel(colonizePlanetDef, state) : null,
    colonizeAvailable: available,
    colonizeRequired: colonizePlanetDef ? colonizePlanetDef.colonizationShips : 0,
    colonizeSufficient: Boolean(colonizePlanetDef && available >= colonizePlanetDef.colonizationShips),
    colonizeCanStart: Boolean(colonizePlanetDef && available > 0),
    colonizeStatusLabel: !colonizePlanetDef
      ? ''
      : available >= colonizePlanetDef.colonizationShips
        ? '可殖民'
        : available > 0
          ? '强行风险'
          : '无舰船',
    colonizeConfirmLabel: !colonizePlanetDef
      ? '确认殖民'
      : available >= colonizePlanetDef.colonizationShips
        ? '确认殖民'
        : '强行殖民',
    colonizeAlertText: !colonizePlanetDef
      ? ''
      : available >= colonizePlanetDef.colonizationShips
        ? `舰船充足：确认后将启动着陆接管，${colonizePlanetDef.colonizationShips} 艘殖民舰队转化为地表设施。`
        : available > 0
          ? `[!] 舰船未达推荐 ${colonizePlanetDef.colonizationShips} 艘，仍可强行殖民，但极易着陆失败并战损舰队。`
          : '[!] 当前无可用舰船，请先建造或维修舰队后再出发殖民。',
    expeditionTarget: expeditionPlanetDef ? planetModel(expeditionPlanetDef, state) : null,
    tradeOffers,
    travelData,
    hasActiveExpedition: Boolean(state.fleet.expedition),
    resultData: ui.selectedResult ? resultModel(ui.selectedResult, state) : null,
    completed: Boolean(state.completedAt),
    tutorialIndex,
    tutorialTotal,
    tutorialSlide,
    tutorialIsLast,
    tutorialIsControlSlide,
    tutorialFromMenu,
    tutorialNextLabel,
    tutorialTempleLabel,
    tutorialGazeLabel,
    tutorialStageHeight,
    voiceCommandPageIndex,
    voiceCommandPageCount,
    voiceCommandPage,
  };
}
