// Deterministic Full-Viewport Layout & Gaze Hit-Box Geometry (Single Source of Truth)
// Computes exact screen regions and interactive hit boxes for both the AIUI .ink page
// and the browser preview so the Canvas gaze reticle aligns pixel-for-pixel with every button.

import * as Game from '../game/engine.js';
import { PLANETS } from '../game/content.js';
import { BRIDGE_ZONES, getBridgeZoneMeta, isBridgeZone } from '../interaction/bridge-spatial.js';
import { buildStarfieldModel, normalizeSectorIndex } from '../interaction/starfield.js';

export const DEFAULT_VIEWPORT = Object.freeze({ width: 480, height: 352 });

export const LAYOUT_METRICS = Object.freeze({
  padX: 12,
  padY: 6,
  tickerHeight: 18,
  bridgeTabsHeight: 42,
  resourceHeight: 24,
  controlBarHeight: 24,
  screenPadTop: 4,
  screenPadBottom: 4,
  headHeight: 26,
  bottomActionHeight: 42,
  gap: 8,
  smallGap: 6,
});

export function normalizeViewport(rawWidth, rawHeight) {
  const width = Number(rawWidth) > 0 ? Math.floor(Number(rawWidth)) : DEFAULT_VIEWPORT.width;
  const height = Number(rawHeight) > 0 ? Math.floor(Number(rawHeight)) : DEFAULT_VIEWPORT.height;
  return {
    width: Math.max(300, width),
    height: Math.max(240, height),
  };
}

export function screenChromeFlags(screen) {
  const isBridge = isBridgeZone(screen);
  return {
    isBridge,
    showTicker: !['boot', 'menu', 'opening', 'battle', 'result', 'starfield'].includes(screen),
    showBridgeTabs: isBridge,
    showResources: isBridge,
    showControlBar: screen !== 'boot' && screen !== 'battle',
  };
}

export function computeFrameGeometry(screen, viewportInput = DEFAULT_VIEWPORT) {
  const { width, height } = normalizeViewport(viewportInput.width, viewportInput.height);
  const chrome = screenChromeFlags(screen);
  const M = LAYOUT_METRICS;

  const innerX = M.padX;
  const innerW = width - M.padX * 2;

  let cursorY = M.padY;
  const tickerRect = chrome.showTicker
    ? { x: innerX, y: cursorY, width: innerW, height: M.tickerHeight }
    : null;
  if (chrome.showTicker) cursorY += M.tickerHeight;

  const bridgeTabsRect = chrome.showBridgeTabs
    ? { x: innerX, y: cursorY, width: innerW, height: M.bridgeTabsHeight }
    : null;
  if (chrome.showBridgeTabs) cursorY += M.bridgeTabsHeight;

  const resourceRect = chrome.showResources
    ? { x: innerX, y: cursorY, width: innerW, height: M.resourceHeight }
    : null;
  if (chrome.showResources) cursorY += M.resourceHeight;

  const controlRect = chrome.showControlBar
    ? { x: innerX, y: height - M.padY - M.controlBarHeight, width: innerW, height: M.controlBarHeight }
    : null;

  const viewportTop = cursorY;
  const viewportBottom = chrome.showControlBar ? controlRect.y : height - M.padY;
  const viewportHeight = Math.max(120, viewportBottom - viewportTop);

  return {
    width,
    height,
    chrome,
    innerX,
    innerW,
    tickerRect,
    bridgeTabsRect,
    resourceRect,
    controlRect,
    viewportRect: {
      x: innerX,
      y: viewportTop,
      width: innerW,
      height: viewportHeight,
    },
  };
}

function splitRow(x, y, totalWidth, height, weights, gap = 8) {
  const count = weights.length;
  const totalGap = gap * Math.max(0, count - 1);
  const usable = Math.max(1, totalWidth - totalGap);
  const weightSum = weights.reduce((acc, w) => acc + w, 0);
  const boxes = [];
  let currentX = x;
  weights.forEach((weight, index) => {
    const w = index === count - 1
      ? Math.round(x + totalWidth - currentX)
      : Math.round((usable * weight) / weightSum);
    boxes.push({ x: currentX, y, width: w, height });
    currentX += w + gap;
  });
  return boxes;
}

export function buildGazeTargets(screen, game, ui = {}, viewportInput = DEFAULT_VIEWPORT) {
  if (!screen || screen === 'boot' || screen === 'battle') return [];

  const frame = computeFrameGeometry(screen, viewportInput);
  const vp = frame.viewportRect;
  const M = LAYOUT_METRICS;
  const targets = [];
  const add = (id, rect, label, extra = {}) => {
    targets.push({
      id,
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      label,
      disabled: Boolean(extra.disabled),
      repeatable: Boolean(extra.repeatable),
      ...extra,
    });
  };

  if (screen === 'menu') {
    const hasReset = game ? Boolean(game.started) : Boolean(ui.menuStarted);
    const headerH = 96;
    const rowH = 44;
    const rowGap = 8;
    const startY = vp.y + M.screenPadTop + headerH + 8;
    const row0 = splitRow(vp.x, startY, vp.width, rowH, [1, 1], 8);
    const row1 = splitRow(vp.x, startY + (rowH + rowGap), vp.width, rowH, [1, 1], 8);
    const row2Y = startY + (rowH + rowGap) * 2;

    add('menu-continue', row0[0], game?.started ? '继续远征' : '选择初始殖民地');
    add('menu-control-toggle', row0[1], ui.menuControlLabel || '操控模式');
    add('menu-tts-toggle', row1[0], ui.menuTtsLabel || '语音播报');
    add('menu-colony-upkeep', row1[1], ui.menuUpkeepLabel || '殖民地维持');
    if (hasReset) {
      const row2 = splitRow(vp.x, row2Y, vp.width, rowH, [1, 1], 8);
      add('menu-reset', row2[0], ui.resetArmed ? '再次确认新远征' : '开始新远征');
      add('menu-exit', row2[1], '退出游戏');
    } else {
      add('menu-exit', { x: vp.x, y: row2Y, width: vp.width, height: rowH }, '退出游戏');
    }
    return targets;
  }

  if (screen === 'opening') {
    const openingPlanets = PLANETS.filter((planet) => (planet.tier || planet.page) === 1);
    const listStartY = vp.y + M.screenPadTop + M.headHeight + 6 + 20 + 6;
    const rowH = 58;
    const rowGap = 8;
    openingPlanets.forEach((planet, index) => {
      add(
        `opening-${planet.id}`,
        { x: vp.x, y: listStartY + index * (rowH + rowGap), width: vp.width, height: rowH },
        `选择 ${planet.name}`,
      );
    });
    const backY = vp.y + vp.height - M.screenPadBottom - M.bottomActionHeight;
    add(
      'opening-back',
      { x: vp.x, y: backY, width: vp.width, height: M.bottomActionHeight },
      '返回主菜单',
    );
    return targets;
  }

  if (isBridgeZone(screen)) {
    // Top 4-tab bridge navigation bar (enlarged 36px buttons inside 42px strip for comfortable gaze dwell)
    if (frame.bridgeTabsRect) {
      const tabBoxes = splitRow(
        frame.bridgeTabsRect.x,
        frame.bridgeTabsRect.y + 3,
        frame.bridgeTabsRect.width,
        frame.bridgeTabsRect.height - 6,
        [11, 11, 11, 9],
        6,
      );
      BRIDGE_ZONES.forEach((zoneId, idx) => {
        const meta = getBridgeZoneMeta(zoneId);
        add(
          `bridge-tab-${zoneId}`,
          tabBoxes[idx],
          `切至 ${meta.shortLabel}`,
          { disabled: screen === zoneId },
        );
      });
      add('bridge-tab-menu', tabBoxes[3], '打开主菜单');
    }

    const contentTop = vp.y + M.screenPadTop + M.headHeight + 6;
    if (screen === 'bridge-left') {
      // harvest-status block: 60px + 8px gap -> mail-entry: 48px (voice button removed as redundant)
      const mailY = contentTop + 60 + 8;
      add('bridge-left-mail', { x: vp.x, y: mailY, width: vp.width, height: 48 }, '打开殖民邮件');
      return targets;
    }

    if (screen === 'bridge-center') {
      // metrics row: 44px + 6px -> objective panel: 54px + 8px -> starfield hero btn: 42px + 6px -> subrow: 32px
      const starfieldY = contentTop + 44 + 6 + 54 + 8;
      add(
        'bridge-center-starfield',
        { x: vp.x, y: starfieldY, width: vp.width, height: 42 },
        '展开全息星域',
      );
      const secondaryY = starfieldY + 42 + 6;
      if (game?.fleet?.expedition) {
        const pair = splitRow(vp.x, secondaryY, vp.width, 32, [1, 1], 8);
        add('bridge-center-travel', pair[0], '查看航行详情');
        add('bridge-voice-listen', pair[1], ui.voiceListening ? '停止语音聆听' : '语音指令');
      } else {
        const voiceW = 148;
        add(
          'bridge-voice-listen',
          { x: vp.x + vp.width - voiceW, y: secondaryY, width: voiceW, height: 32 },
          ui.voiceListening ? '停止语音聆听' : '语音指令',
        );
      }
      return targets;
    }

    // bridge-right
    // fleet-hero: 36px + 8px -> 3 action buttons: 46px (build & repair support continuous gaze dwell repeat)
    const actionsY = contentTop + 36 + 8;
    const triple = splitRow(vp.x, actionsY, vp.width, 46, [1, 1, 1], 8);
    add('bridge-right-build', triple[0], '建造 20 艘舰船', { repeatable: true });
    add('bridge-right-repair', triple[1], '维修 10 艘舰船', { repeatable: true });
    add('bridge-right-trade', triple[2], '阵营贸易');
    return targets;
  }

  if (screen === 'starfield') {
    const sectorIndex = normalizeSectorIndex(ui.starfieldSector);
    const navY = vp.y + 4;
    const navH = 34;
    const navBoxes = splitRow(vp.x, navY, vp.width, navH, [16, 16, 11], 8);
    add('starfield-sector-0', navBoxes[0], '切至近域星区', { disabled: sectorIndex === 0 });
    add('starfield-sector-1', navBoxes[1], '切至深空星区', { disabled: sectorIndex === 1 });
    add('starfield-back', navBoxes[2], '返回中枢舰桥');

    const stageY = navY + navH + 6;
    const cardH = 30;
    const stageH = Math.max(150, vp.y + vp.height - M.screenPadBottom - cardH - 6 - stageY);
    const model = buildStarfieldModel(game, {
      sectorIndex,
      stageWidth: vp.width,
      stageHeight: stageH,
      focusedPlanetId: ui.focusedPlanetId || '',
      isGazeMode: true,
    });
    model.activeNodes.forEach((node) => {
      add(
        node.focusId,
        {
          x: vp.x + node.x,
          y: stageY + node.y,
          width: node.width,
          height: node.height,
        },
        `查看 ${node.name}`,
        { planetId: node.id },
      );
    });
    return targets;
  }

  const bottomY = vp.y + vp.height - M.screenPadBottom - M.bottomActionHeight;

  if (screen === 'planet') {
    const planet = PLANETS.find((item) => item.id === ui.selectedPlanetId) || null;
    const planetState = planet ? game?.planets?.[planet.id] : null;
    const hasAction = Boolean(
      planet && planetState && (
        (planet.hostile && planetState.owner !== 'player')
        || (planet.originOwner === 'unowned' && planetState.owner !== 'player')
        || (planetState.owner === 'player' && planet.originOwner !== 'unowned')
      ),
    );
    if (hasAction) {
      const pair = splitRow(vp.x, bottomY, vp.width, M.bottomActionHeight, [1, 1], 8);
      add('planet-back', pair[0], '返回星域');
      add('planet-action', pair[1], '执行行星指令');
    } else {
      add('planet-back', { x: vp.x, y: bottomY, width: vp.width, height: M.bottomActionHeight }, '返回星域');
    }
    return targets;
  }

  if (screen === 'colonize') {
    const pair = splitRow(vp.x, bottomY, vp.width, M.bottomActionHeight, [1, 1], 8);
    const available = game ? Game.getAvailableShips(game) : (ui.colonizeAvailable ?? 0);
    const canStart = game ? available > 0 : Boolean(ui.colonizeCanStart);
    const targetId = ui.colonizeTarget?.id || ui.selectedPlanetId || '';
    const planet = PLANETS.find((item) => item.id === targetId) || null;
    const confirmLabel = planet && available < planet.colonizationShips
      ? '强行殖民'
      : (ui.colonizeConfirmLabel || '确认殖民');
    add('colonize-back', pair[0], '返回行星详情');
    add('colonize-confirm', pair[1], confirmLabel, { disabled: !canStart });
    return targets;
  }

  if (screen === 'mail') {
    const pendingEvents = game?.pendingEvents || [];
    const listStartY = vp.y + M.screenPadTop + M.headHeight + 8;
    const rowH = 58;
    const rowGap = 8;
    pendingEvents.forEach((event, index) => {
      add(
        `mail-row-${event.id}`,
        { x: vp.x, y: listStartY + index * (rowH + rowGap), width: vp.width, height: rowH },
        `阅读 ${event.title}`,
      );
    });
    add('mail-back', { x: vp.x, y: bottomY, width: vp.width, height: M.bottomActionHeight }, '返回左舷总览');
    return targets;
  }

  if (screen === 'mail-detail') {
    const activeEvent = ui.activeEvent
      || game?.pendingEvents?.find((item) => item.id === ui.activeEventId)
      || null;
    const bodyHeight = 76;
    const optionsStartY = vp.y + M.screenPadTop + M.headHeight + 6 + bodyHeight + 8;
    const optH = 54;
    const optGap = 8;
    if (activeEvent && Array.isArray(activeEvent.options)) {
      activeEvent.options.forEach((option, index) => {
        add(
          `mail-option-${index}`,
          { x: vp.x, y: optionsStartY + index * (optH + optGap), width: vp.width, height: optH },
          `选择 ${option.label}`,
        );
      });
    }
    const pair = splitRow(vp.x, bottomY, vp.width, M.bottomActionHeight, [1, 1], 8);
    add('mail-detail-speak', pair[0], ui.ttsSpeaking ? '停止朗读' : '朗读邮件');
    add('mail-detail-back', pair[1], '返回邮箱');
    return targets;
  }

  if (screen === 'trade') {
    const listStartY = vp.y + M.screenPadTop + M.headHeight + 6;
    const rowH = 46;
    const rowGap = 6;
    Game.TRADE_OFFERS.forEach((offer, index) => {
      add(
        `trade-offer-${offer.id}`,
        { x: vp.x, y: listStartY + index * (rowH + rowGap), width: vp.width, height: rowH },
        `交换 ${offer.name}`,
      );
    });
    add('trade-back', { x: vp.x, y: bottomY, width: vp.width, height: M.bottomActionHeight }, '返回右舷舰队');
    return targets;
  }

  if (screen === 'expedition') {
    // head(26) + 8 + topMetrics(48) + 6 + alert(20) + 4 + rule(18) + 10 -> invest row height 54px
    const investY = vp.y + M.screenPadTop + M.headHeight + 8 + 48 + 6 + 20 + 4 + 18 + 10;
    const investH = 54;
    const stepW = 112;
    add(
      'expedition-minus',
      { x: vp.x, y: investY, width: stepW, height: investH },
      '减少 10 艘',
      { repeatable: true },
    );
    add(
      'expedition-plus',
      { x: vp.x + vp.width - stepW, y: investY, width: stepW, height: investH },
      '增加 10 艘',
      { repeatable: true },
    );
    const pair = splitRow(vp.x, bottomY, vp.width, M.bottomActionHeight, [1, 1], 8);
    add('expedition-back', pair[0], '返回行星详情');
    add('expedition-confirm', pair[1], '确认远征', { disabled: Number(ui.investment) <= 0 });
    return targets;
  }

  if (screen === 'travel') {
    add('travel-bridge', { x: vp.x, y: bottomY, width: vp.width, height: M.bottomActionHeight }, '返回中枢等待');
    return targets;
  }

  if (screen === 'result') {
    add('result-finish', { x: vp.x, y: bottomY, width: vp.width, height: M.bottomActionHeight }, '返回舰桥');
    return targets;
  }

  return targets;
}
