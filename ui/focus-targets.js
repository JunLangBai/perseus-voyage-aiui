// Unified Action & Focus Target Registry for Both Gaze Mode and Temple Mode
// Every target ID matches ui/gaze-layout.js 1-to-1 so gaze dwell confirmation
// and temple swipe/tap activation share the exact same deterministic state transitions.

import * as Game from '../game/engine.js';
import { PLANETS, TUTORIAL_SLIDES } from '../game/content.js';
import { isBridgeHub, isBridgeZone } from '../interaction/bridge-spatial.js';
import { normalizeSectorIndex, sectorPlanets, STARFIELD_SECTORS } from '../interaction/starfield.js';
import { DEFAULT_VIEWPORT } from './gaze-layout.js';
import { ownerLabel, PLANET_BY_ID, resolveControlMode } from './view-model.js';

export { DEFAULT_VIEWPORT };

export function buildFocusTargets(screen, game, ui = {}, actions = {}) {
  const targets = [];
  const add = (target) => targets.push(target);
  const call = (name, payload) => () => {
    if (typeof actions[name] === 'function') return actions[name](payload);
    return undefined;
  };

  if (screen === 'menu') {
    const hasReset = game ? Boolean(game.started) : Boolean(ui.menuStarted);
    const controlMode = resolveControlMode(game);
    const ttsMode = game?.settings?.ttsMode || 'critical';
    const ttsLabel = ttsMode === 'full' ? '完整' : ttsMode === 'off' ? '关闭' : '仅关键';

    add({
      id: 'menu-continue',
      label: game && game.started ? '继续远征' : '选择初始殖民地',
      default: true,
      run: call('continueFromMenu'),
    });
    add({
      id: 'menu-control-toggle',
      label: ui.menuControlLabel || `操控模式：${controlMode === 'gaze' ? '视线控制' : '镜腿操控'}`,
      run: call('toggleControlMode'),
    });
    add({
      id: 'menu-tts-toggle',
      label: ui.menuTtsLabel || `语音播报：${ttsLabel}`,
      run: call('cycleTtsMode'),
    });
    add({
      id: 'menu-voice-commands',
      label: '语音指令列表',
      run: call('goVoiceCommands'),
    });
    add({
      id: 'menu-colony-upkeep',
      label: ui.menuUpkeepLabel || `殖民地维持：${game?.settings?.colonyUpkeepEnabled ? '开启' : '关闭'}`,
      run: call('toggleColonyUpkeep'),
    });
    add({
      id: 'menu-tutorial',
      label: '新手教程',
      run: call('openTutorial', { fromMenu: true }),
    });
    if (hasReset) {
      add({
        id: 'menu-reset',
        label: ui.resetArmed ? '再次确认新远征' : '开始新远征',
        run: call('requestReset'),
      });
    }
    add({
      id: 'menu-exit',
      label: '退出游戏',
      run: call('requestExit'),
    });
    return targets;
  }

  if (screen === 'tutorial') {
    const rawIdx = Number(ui.tutorialIndex) || 0;
    const clampedIdx = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Math.floor(rawIdx)));
    const slide = TUTORIAL_SLIDES[clampedIdx] || TUTORIAL_SLIDES[0];
    const isControlSlide = slide?.id === 'controls';
    const isLast = clampedIdx >= TUTORIAL_SLIDES.length - 1;
    const controlMode = resolveControlMode(game);
    const nextLabel = isLast
      ? (ui.tutorialFromMenu ? '完成教程' : '开始远征')
      : `下一张 (${clampedIdx + 1}/${TUTORIAL_SLIDES.length})`;
    if (isControlSlide) {
      add({
        id: 'tutorial-mode-temple',
        label: controlMode === 'temple' ? '镜腿操控（当前·默认）' : '切换为镜腿操控',
        default: controlMode === 'temple',
        run: call('selectControlMode', { mode: 'temple' }),
      });
      add({
        id: 'tutorial-mode-gaze',
        label: controlMode === 'gaze' ? '视线控制（当前）' : '切换为视线控制',
        default: controlMode === 'gaze',
        run: call('selectControlMode', { mode: 'gaze' }),
      });
    }
    add({
      id: 'tutorial-skip',
      label: '全部跳过',
      run: call('skipTutorial'),
    });
    add({
      id: 'tutorial-next',
      label: nextLabel,
      default: !isControlSlide,
      run: call('nextTutorialSlide'),
    });
    return targets;
  }

  if (screen === 'voice-commands') {
    add({
      id: 'voice-help-prev',
      label: '上一页',
      run: call('stepVoiceCommandPage', { delta: -1 }),
    });
    add({
      id: 'voice-help-back',
      label: '返回系统菜单',
      run: call('goMenu'),
    });
    add({
      id: 'voice-help-next',
      label: '下一页',
      default: true,
      run: call('stepVoiceCommandPage', { delta: 1 }),
    });
    return targets;
  }

  if (screen === 'opening') {
    const openingPlanets = PLANETS.filter((planet) => (planet.tier || planet.page) === 1);
    openingPlanets.forEach((planet, index) => {
      add({
        id: `opening-${planet.id}`,
        planetId: planet.id,
        label: `选择 ${planet.name}`,
        default: index === 0,
        run: call('startColony', { planetId: planet.id }),
      });
    });
    add({
      id: 'opening-back',
      label: '返回主菜单',
      run: call('goMenu'),
    });
    return targets;
  }

  // Pseudo-3D Spatial Bridge Console: 3 side-by-side holographic panels + 2 lower dock utilities
  if (isBridgeHub(screen)) {
    const hasExpedition = Boolean(game?.fleet?.expedition);
    add({
      id: 'bridge-hub-left',
      label: '展开 01 左舷总览',
      run: call('expandBridgeZone', { zone: 'bridge-left' }),
    });
    add({
      id: 'bridge-hub-center',
      label: '展开 02 中枢星盘',
      default: true,
      run: call('expandBridgeZone', { zone: 'bridge-center' }),
    });
    add({
      id: 'bridge-hub-right',
      label: '展开 03 右舷舰队',
      run: call('expandBridgeZone', { zone: 'bridge-right' }),
    });
    add({
      id: 'bridge-hub-menu',
      label: '打开系统菜单',
      run: call('goMenu'),
    });
    if (hasExpedition) {
      add({
        id: 'bridge-hub-secondary',
        label: '查看远征航行详情',
        run: call('goTravel'),
      });
    } else {
      add({
        id: 'bridge-hub-secondary',
        label: ui.voiceListening ? '停止语音聆听' : '语音指令',
        run: call('triggerVoiceListen'),
      });
    }
    return targets;
  }

  // Expanded Fixed Bridge Panels: head-locked workspace with explicit "返回控制台" button
  if (isBridgeZone(screen)) {
    const addReturnConsole = () => {
      add({
        id: 'bridge-back-console',
        label: '返回控制台',
        run: call('goBridgeConsole', { fromZone: screen }),
      });
    };

    if (screen === 'bridge-left') {
      const mailPending = game ? game.pendingEvents.length : Number(ui.mailPending) || 0;
      add({
        id: 'bridge-left-mail',
        label: `殖民邮件 ${mailPending} 封`,
        default: true,
        run: call('goMail'),
      });
      addReturnConsole();
      return targets;
    }

    if (screen === 'bridge-center') {
      add({
        id: 'bridge-center-starfield',
        label: '展开全息星域',
        default: true,
        run: call('goStarfield'),
      });
      if (game?.fleet?.expedition) {
        add({
          id: 'bridge-center-travel',
          label: '查看航行详情',
          run: call('goTravel'),
        });
      }
      add({
        id: 'bridge-voice-listen',
        label: ui.voiceListening ? '停止语音聆听' : '语音指令',
        run: call('triggerVoiceListen'),
      });
      addReturnConsole();
      return targets;
    }

    // bridge-right
    add({
      id: 'bridge-right-build',
      label: '建造 20 艘舰船',
      default: true,
      run: call('buildFleet'),
    });
    add({
      id: 'bridge-right-repair',
      label: '维修 10 艘舰船',
      run: call('repairFleet'),
    });
    add({
      id: 'bridge-right-trade',
      label: '阵营贸易',
      run: call('goTrade'),
    });
    addReturnConsole();
    return targets;
  }

  // Dual-Sector Starfield Screen
  if (screen === 'starfield') {
    const sectorIndex = normalizeSectorIndex(ui.starfieldSector);
    const planetsInSector = sectorPlanets(sectorIndex, PLANETS);
    const preferredPlanetId = ui.focusedPlanetId || '';
    const hasPreferred = planetsInSector.some((p) => p.id === preferredPlanetId);

    planetsInSector.forEach((planet, idx) => {
      const planetState = game?.planets?.[planet.id];
      const ownerText = planetState ? ownerLabel(planetState.owner) : ownerLabel(planet.originOwner);
      add({
        id: `star-planet-${planet.id}`,
        planetId: planet.id,
        label: `查看 ${planet.name} / ${ownerText}`,
        default: hasPreferred ? planet.id === preferredPlanetId : idx === 0,
        run: call('openPlanet', { planetId: planet.id }),
      });
    });

    const otherSector = sectorIndex === 0 ? 1 : 0;
    add({
      id: `starfield-sector-${otherSector}`,
      label: `切至 ${STARFIELD_SECTORS[otherSector].shortLabel}`,
      run: call('selectStarfieldSector', { sector: otherSector }),
    });
    add({
      id: 'starfield-back',
      label: '返回中枢舰桥',
      run: call('goBridgeZone', { zone: 'bridge-center' }),
    });
    return targets;
  }

  if (screen === 'planet') {
    const planet = PLANET_BY_ID[ui.selectedPlanetId];
    const planetState = planet ? game?.planets?.[planet.id] : null;
    add({
      id: 'planet-back',
      label: '返回星域',
      default: !planet || (!planet.hostile && !planet.colonizationShips),
      run: call('goBack'),
    });
    if (planet && planetState) {
      if (planet.hostile && planetState.owner !== 'player') {
        add({
          id: 'planet-action',
          planetId: planet.id,
          label: `配置 ${planet.name} 远征`,
          default: true,
          run: call('prepareExpedition', { planetId: planet.id }),
        });
      } else if (planet.originOwner === 'unowned' && planetState.owner !== 'player') {
        add({
          id: 'planet-action',
          planetId: planet.id,
          label: `殖民 ${planet.name}`,
          default: true,
          run: call('openColonize'),
        });
      } else if (planetState.owner === 'player' && planet.originOwner !== 'unowned') {
        add({
          id: 'planet-action',
          planetId: planet.id,
          label: ui.returnArmed ? '再次确认归还殖民地' : '归还殖民地',
          run: call('returnColony'),
        });
      }
    }
    return targets;
  }

  if (screen === 'colonize') {
    const available = game ? Game.getAvailableShips(game) : (ui.colonizeAvailable ?? 0);
    const canStart = game ? available > 0 : Boolean(ui.colonizeCanStart);
    const targetId = ui.colonizeTarget?.id || ui.selectedPlanetId || '';
    const planet = PLANET_BY_ID[targetId];
    const confirmLabel = planet && available < planet.colonizationShips
      ? '强行殖民'
      : (ui.colonizeConfirmLabel || '确认殖民');
    add({
      id: 'colonize-back',
      label: '返回行星详情',
      default: !canStart,
      run: call('goBack'),
    });
    if (canStart) {
      add({
        id: 'colonize-confirm',
        label: confirmLabel,
        default: true,
        run: call('confirmColonize'),
      });
    }
    return targets;
  }

  if (screen === 'mail') {
    const pendingEvents = game?.pendingEvents || [];
    pendingEvents.forEach((event, index) => {
      add({
        id: `mail-row-${event.id}`,
        label: `邮件 ${index + 1} / ${event.title}`,
        default: index === 0,
        run: call('openMailEvent', { eventId: event.id }),
      });
    });
    add({
      id: 'mail-back',
      label: '返回左舷总览',
      default: pendingEvents.length === 0,
      run: call('goBridgeZone', { zone: 'bridge-left' }),
    });
    return targets;
  }

  if (screen === 'mail-detail') {
    const activeEvent = ui.activeEvent;
    if (activeEvent) {
      activeEvent.options.forEach((option, index) => {
        add({
          id: `mail-option-${index}`,
          label: `选择 ${option.label}`,
          default: index === 0,
          run: call('selectMailOption', { optionIndex: index }),
        });
      });
    }
    add({
      id: 'mail-detail-speak',
      label: ui.ttsSpeaking ? '停止朗读' : '朗读邮件',
      run: call('toggleReadActiveMail'),
    });
    add({
      id: 'mail-detail-back',
      label: '返回邮箱',
      run: call('goBack'),
    });
    return targets;
  }

  if (screen === 'trade') {
    Game.TRADE_OFFERS.forEach((offer, index) => {
      add({
        id: `trade-offer-${offer.id}`,
        label: `交换 ${offer.name}`,
        default: index === 0,
        run: call('tradeOffer', { offerId: offer.id }),
      });
    });
    add({
      id: 'trade-back',
      label: '返回右舷舰队',
      run: call('goBridgeZone', { zone: 'bridge-right' }),
    });
    return targets;
  }

  if (screen === 'expedition') {
    add({
      id: 'expedition-minus',
      label: '减少 10 艘出征舰船',
      run: call('adjustInvestment', { delta: -10 }),
    });
    add({
      id: 'expedition-plus',
      label: '增加 10 艘出征舰船',
      default: true,
      run: call('adjustInvestment', { delta: 10 }),
    });
    add({
      id: 'expedition-back',
      label: '返回行星详情',
      run: call('goBack'),
    });
    if (Number(ui.investment) > 0) {
      add({
        id: 'expedition-confirm',
        label: `确认远征 ${ui.investment} 艘`,
        run: call('confirmExpedition'),
      });
    }
    return targets;
  }

  if (screen === 'travel') {
    add({
      id: 'travel-bridge',
      label: '返回中枢等待',
      default: true,
      run: call('goBridgeZone', { zone: 'bridge-center' }),
    });
    return targets;
  }

  if (screen === 'result') {
    add({
      id: 'result-finish',
      label: '返回舰桥',
      default: true,
      run: call('finishResult'),
    });
  }

  return targets;
}
