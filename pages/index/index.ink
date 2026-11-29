<script def>
{
  "navigationBarTitleText": "英仙座远航",
  "description": "Rokid AIUI 视线控制 / 镜腿操控双模独立架构与水平平移三区舰桥策略应用。"
}
</script>

<script setup>
import wx from 'wx';
import * as Game from '../../game/engine.js';
import {
  formatBattleResultTts,
  formatExpeditionDepartureTts,
  PLANETS,
} from '../../game/content.js';
import {
  clearPendingTap,
  createTempleInputState,
  DOUBLE_TAP_WINDOW_MS,
  findDefaultFocusIndex,
  findFocusIndex,
  moveFocusIndex,
  templeIntent,
} from '../../interaction/temple.js';
import {
  isBridgeZone,
  normalizeBridgeZone,
} from '../../interaction/bridge-spatial.js';
import {
  nextRecommendedPlanet,
  normalizeSectorIndex,
  planetSectorIndex,
} from '../../interaction/starfield.js';
import {
  GazeAimController,
  neutralSpatialPatch,
} from '../../interaction/spatial-controller.js';
import { CutscenePlayer } from '../../interaction/cutscene-renderer.js';
import { VoiceTtsController } from '../../interaction/voice-tts.js';
import {
  parseVoiceCommand,
  VoiceListenController,
} from '../../interaction/voice-commands.js';
import {
  buildGazeTargets,
  DEFAULT_VIEWPORT,
  normalizeViewport,
} from '../../ui/gaze-layout.js';
import {
  buildInvestmentView,
  buildPageViewModel,
  buildTravelData,
  PLANET_BY_ID,
  resolveControlMode,
  resultModel,
  TTS_MODE_LABELS,
} from '../../ui/view-model.js';
import { buildFocusTargets } from '../../ui/focus-targets.js';

const NATIVE_TAP_SUPPRESS_MS = 850;
const KEY_AFTER_NATIVE_TAP_SUPPRESS_MS = 500;
const ACTION_DEBOUNCE_MS = 280;

function eventDataset(event) {
  if (event && event.currentTarget && event.currentTarget.dataset) return event.currentTarget.dataset;
  if (event && event.target && event.target.dataset) return event.target.dataset;
  return {};
}

function shallowOrSmallEqual(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left)) {
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!shallowOrSmallEqual(left[i], right[i])) return false;
    }
    return true;
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const k = leftKeys[i];
    if (!shallowOrSmallEqual(left[k], right[k])) return false;
  }
  return true;
}

function diffStatePatch(current, next) {
  const delta = {};
  let changed = false;
  const keys = Object.keys(next);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (!shallowOrSmallEqual(current[key], next[key])) {
      delta[key] = next[key];
      changed = true;
    }
  }
  return changed ? delta : null;
}

export default {
  data: {
    screen: 'boot',
    layer: 'panel',
    transitionClass: 'slide-in-right',
    isBridge: false,
    isStarfield: false,
    showTicker: false,
    showResources: false,
    showBridgeTabs: false,
    showControlBar: false,
    showGazeCanvas: false,
    canvasWidth: DEFAULT_VIEWPORT.width,
    canvasHeight: DEFAULT_VIEWPORT.height,
    viewportWidth: 456,
    viewportHeight: 242,
    bridgeTrackWidth: 456 * 3,
    bridgeTrackX: 0,
    controlMode: 'gaze',
    isGazeControl: true,
    isTempleControl: false,
    gazeStarting: false,
    gazeActive: false,
    gazeFallback: false,
    gazeSensorKind: '',
    gazeFocusId: '',
    gazeFocusLabel: '',
    gazeMode: false,
    gazeControlEnabled: true,
    spatialEnabled: true,
    spatialActive: false,
    reticleLocked: false,
    bridgeTitle: '',
    bridgeLeftHint: '',
    bridgeRightHint: '',
    bridgeTabs: [],
    menuStarted: false,
    menuOwned: 0,
    menuShips: 0,
    menuStatus: '等待建立第一座殖民地',
    menuPrimaryLabel: '选择初始殖民地',
    menuUpkeepLabel: '殖民地维持：开启',
    menuControlLabel: '操控模式：视线控制',
    menuSpatialLabel: '操控模式：视线控制',
    menuGazeLabel: '操控模式：视线控制',
    menuTtsLabel: '语音播报：仅关键',
    menuRestartLabel: '开始新远征',
    ttsMode: 'critical',
    ttsModeLabel: '仅关键',
    voiceListening: false,
    ttsSpeaking: false,
    tickerText: '深空中继在线',
    resourceItems: [],
    claimReady: false,
    autoHarvestStatus: '',
    colonyUpkeepEnabled: true,
    colonyUpkeepLine: '',
    totalOwned: 0,
    nextObjective: '',
    nextObjectiveTitle: '',
    nextObjectiveMeta: '',
    mailPending: 0,
    availableShips: 0,
    totalShips: 0,
    damagedShips: 0,
    fleetDamageLabel: '舰队完好',
    researchValue: 0,
    researchCostLabel: 'x1.00',
    buildCostLine: '',
    repairCostLine: '',
    maintenanceText: '',
    maintenanceWarning: false,
    relationLine: '',
    relationStarCore: 50,
    relationHeavyWall: 50,
    activeNav: 'bridge-left',
    openingPlanets: [],
    starfieldSector: 0,
    starfieldSectorLabels: ['近域星区 · 1-2航段', '深空星区 · 3-4航段'],
    starfieldStageWidth: 456,
    starfieldStageHeight: 230,
    starfieldTrackWidth: 912,
    starfieldTrackX: 0,
    starfieldInnerNodes: [],
    starfieldOuterNodes: [],
    starfieldTargetCard: '',
    starfieldRecommendedId: '',
    focusedPlanetId: '',
    mailEvents: [],
    activeEvent: null,
    activeEventId: '',
    eventOptions: [],
    selectedOptionIndex: -1,
    selectedPlanetId: '',
    selectedPlanet: null,
    focusTargetId: '',
    focusTargetLabel: '等待操作',
    focusPosition: '0/0',
    controlPrefix: '视线',
    controlHelp: '转头瞄准目标 · 停留一圈确认',
    colonizeTarget: null,
    colonizeAvailable: 0,
    colonizeRequired: 0,
    colonizeSufficient: false,
    colonizeCanStart: false,
    colonizeStatusLabel: '',
    colonizeConfirmLabel: '确认殖民',
    colonizeAlertText: '',
    expeditionTarget: null,
    investment: 0,
    investmentMax: 0,
    expeditionDanger: '',
    expeditionWinChance: 0,
    travelData: null,
    hasActiveExpedition: false,
    battleStageClass: 'stalemate',
    battleKind: 'battle',
    battleSignal: 'FLEET CONTACT · 轨道交火中',
    battleTargetName: '',
    battleTitle: '',
    battleSubtitle: '',
    travelCanvasHeight: 152,
    battleCanvasHeight: 224,
    resultData: null,
    tradeOffers: [],
    resetArmed: false,
    returnArmed: false,
    toastText: '',
    toastVisible: false,
    loadNotice: '',
    completed: false,
  },

  onLoad() {
    // Do NOT call enableWorldAwareness() unconditionally here:
    // GazeAimController activates it only as Tier-2 sensor fallback when gaze mode is chosen,
    // preventing conflicts with AbsoluteOrientationSensor and keeping temple mode 100% sensor-free.
    const viewport = normalizeViewport(globalThis.innerWidth, globalThis.innerHeight);
    this._viewport = viewport;
    this._focusContextKey = '';
    this._focusIndex = -1;
    this._focusTargetId = '';
    this._pendingTapTargetId = '';
    this._pendingTapScreen = '';
    this._lastTempleKeyAt = 0;
    this._lastNativeTapAt = 0;
    this._lastActionExecutedAt = 0;
    this._templeInputState = createTempleInputState();
    this._singleTapTimer = null;
    this._singleTapToken = 0;
    this._clockTimer = null;
    this._autosaveTimer = null;
    this._gazeFallbackNotified = false;
    this._selectedResult = null;
    this._ambientTickerText = '深空中继在线';
    this._renderedTickerAmbient = '';
    this._cachedGazeTargets = null;
    this._gazeTargetsDirty = true;
    this._cutscene = new CutscenePlayer({ frameMs: 48 });
    this._gaze = this.createGazeController();
    this._tts = this.createTtsController();
    this._voiceListen = this.createVoiceListenController();

    this._game = Game.loadState(localStorage, Date.now());
    const reconciled = Game.reconcileState(this._game, Date.now());
    this._game = reconciled.state;
    if (reconciled.changed) {
      Game.persistState(this._game, localStorage);
    }

    if (!this._game.started) {
      this._resumeScreen = 'opening';
    } else if (this._game.lastBattleResult) {
      this._selectedResult = this._game.lastBattleResult;
      this._resumeScreen = 'result';
    } else if (this._game.fleet.expedition) {
      this._resumeScreen = 'travel';
    } else {
      this._resumeScreen = 'bridge-left';
    }

    const loadPatch = {
      screen: 'boot',
      canvasWidth: viewport.width,
      canvasHeight: viewport.height,
    };
    if (this._game.loadFailed) {
      loadPatch.loadNotice = '存档读取异常，已载入安全默认状态。';
    }
    this.setData(loadPatch);
    this.renderAll();

    this._bootTimer = setTimeout(() => {
      this._bootTimer = null;
      this.setData({ screen: 'menu', transitionClass: 'slide-in-right' });
      this.renderAll();
      this.syncControlModeRuntime();
    }, 650);
  },

  onShow() {
    this.startClock();
    this.refreshFromClock();
    this.syncControlModeRuntime();
    this.syncCutsceneRuntime();
  },

  onHide() {
    this.stopCutscene();
    this.stopGazeMode();
    this.stopVoiceResources();
    this.stopClock();
    this.cancelPendingTempleTap();
    if (this._game) this.persist();
  },

  onUnload() {
    this.stopCutscene();
    this.stopGazeMode();
    this.stopVoiceResources();
    this.stopClock();
    if (this._game) this.persist();
    this.clearToastTimer();
    this.clearBattleTimer();
    this.cancelPendingTempleTap();
    if (this._bootTimer) {
      clearTimeout(this._bootTimer);
      this._bootTimer = null;
    }
  },

  stopCutscene() {
    if (this._cutscene) {
      this._cutscene.stop();
    }
  },

  syncCutsceneRuntime() {
    const screen = this.data.screen;
    if (!this._cutscene) {
      this._cutscene = new CutscenePlayer({ frameMs: 48 });
    }
    const width = Number(this.data.viewportWidth) || 456;

    if (screen === 'travel' && this._game?.fleet?.expedition) {
      if (typeof wx === 'undefined' || typeof wx.createCanvasContext !== 'function') {
        this._cutscene.stop();
        return;
      }
      const expedition = this._game.fleet.expedition;
      const total = Math.max(1000, expedition.arrivedAt - expedition.startedAt);
      this._cutscene.start({
        mode: 'travel',
        width,
        height: this.data.travelCanvasHeight || 152,
        startedAt: expedition.startedAt,
        durationMs: total,
        getContext: () => wx.createCanvasContext('travelCanvas'),
        getMeta: () => {
          const activeExp = this._game?.fleet?.expedition;
          if (!activeExp) return { progressRatio: 1 };
          const span = Math.max(1000, activeExp.arrivedAt - activeExp.startedAt);
          return {
            progressRatio: Math.max(0, Math.min(1, (Date.now() - activeExp.startedAt) / span)),
          };
        },
      });
      return;
    }

    if (screen === 'battle' && this._selectedResult) {
      if (typeof wx === 'undefined' || typeof wx.createCanvasContext !== 'function') {
        this._cutscene.stop();
        return;
      }
      const result = this._selectedResult;
      const isColonize = result.kind === 'colonize';
      const targetDef = PLANET_BY_ID[result.targetId];
      this._cutscene.start({
        mode: isColonize ? 'colonize' : 'battle',
        width,
        height: this.data.battleCanvasHeight || 224,
        startedAt: Date.now(),
        durationMs: isColonize ? 3600 : 4200,
        getContext: () => wx.createCanvasContext('battleCanvas'),
        meta: {
          won: Boolean(result.won),
          cgType: result.cgType,
          originOwner: targetDef?.originOwner || 'starCore',
        },
      });
      return;
    }

    this._cutscene.stop();
  },

  createTtsController() {
    return new VoiceTtsController({
      getMode: () => this._game?.settings?.ttsMode || 'critical',
      onSpeakingChange: (speaking) => {
        this.setData({ ttsSpeaking: speaking });
      },
    });
  },

  ensureTts() {
    if (!this._tts) {
      this._tts = this.createTtsController();
    }
    return this._tts;
  },

  createVoiceListenController() {
    return new VoiceListenController({
      onStateChange: (listening) => {
        this.setData({ voiceListening: listening });
      },
      onTranscript: (transcript) => {
        const handled = this.executeVoiceText(transcript, 'recognition');
        if (!handled) {
          this.showToast(`未识别口令：${transcript}`);
        }
      },
      onError: (message) => {
        this.showToast(message);
      },
    });
  },

  ensureVoiceListen() {
    if (!this._voiceListen) {
      this._voiceListen = this.createVoiceListenController();
    }
    return this._voiceListen;
  },

  stopMailNarration() {
    if (this._tts) {
      this._tts.stopLongPlayback();
    }
  },

  stopVoiceResources() {
    if (this._tts) {
      this._tts.stopAll();
    }
    if (this._voiceListen) {
      this._voiceListen.abort();
    }
  },

  createGazeController() {
    const viewport = this._viewport || DEFAULT_VIEWPORT;
    return new GazeAimController({
      width: viewport.width,
      height: viewport.height,
      getPage: () => this,
      createCanvas: () => (typeof wx !== 'undefined' && typeof wx.createCanvasContext === 'function'
        ? wx.createCanvasContext('gazeCanvas')
        : null),
      isInteractive: () => this.data.screen !== 'boot' && this.data.screen !== 'battle',
      getTargets: () => this.getCurrentGazeTargets(),
      onModeChange: (mode, sensorKind) => this.handleGazeModeChange(mode, sensorKind),
      onFocusChange: (targetId, target) => this.handleGazeFocusChange(targetId, target),
      onConfirm: (targetId) => this.handleGazeConfirm(targetId),
      onFallback: (message) => {
        if (!this._gazeFallbackNotified && this.data.screen !== 'boot') {
          this._gazeFallbackNotified = true;
          this.showToast(message);
        }
      },
    });
  },

  ensureGazeController() {
    if (!this._gaze) {
      this._gaze = this.createGazeController();
    }
    return this._gaze;
  },

  invalidateGazeTargets() {
    this._gazeTargetsDirty = true;
    this._cachedGazeTargets = null;
  },

  getCurrentGazeTargets() {
    if (!this._game) return [];
    if (!this._gazeTargetsDirty && Array.isArray(this._cachedGazeTargets)) {
      return this._cachedGazeTargets;
    }
    const viewport = this._viewport || {
      width: this.data.canvasWidth || DEFAULT_VIEWPORT.width,
      height: this.data.canvasHeight || DEFAULT_VIEWPORT.height,
    };
    this._cachedGazeTargets = buildGazeTargets(this.data.screen, this._game, this.data, viewport);
    this._gazeTargetsDirty = false;
    return this._cachedGazeTargets;
  },

  isGazeControlActive() {
    return resolveControlMode(this._game) === 'gaze' && !this.data.gazeFallback;
  },

  handleGazeModeChange(mode, sensorKind = '') {
    if (mode === 'starting') {
      this.setData({
        gazeStarting: true,
        gazeActive: false,
        gazeFallback: false,
        gazeSensorKind: sensorKind,
        gazeMode: false,
        spatialActive: false,
      });
      this.renderAll();
      return;
    }
    if (mode === 'active') {
      this._gazeFallbackNotified = false;
      this.setData({
        gazeStarting: false,
        gazeActive: true,
        gazeFallback: false,
        gazeSensorKind: sensorKind,
        gazeMode: true,
        spatialActive: true,
      });
      this.renderAll();
      return;
    }
    if (mode === 'fallback') {
      this.setData({
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFallback: true,
        gazeFocusId: '',
        gazeFocusLabel: '',
      });
      this.renderAll();
      return;
    }
    this.setData({
      ...neutralSpatialPatch(),
      gazeStarting: false,
      gazeFallback: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.renderAll();
  },

  handleGazeFocusChange(targetId, target) {
    if (!this.isGazeControlActive()) return;
    const nextId = targetId || '';
    const label = target?.label || '';
    const patch = {
      gazeFocusId: nextId,
      gazeFocusLabel: label,
      focusTargetId: nextId,
      focusTargetLabel: label || '移动视线瞄准按钮或页签',
      focusPosition: nextId ? '锁定' : '待瞄',
      reticleLocked: Boolean(nextId),
    };
    if (this.data.screen === 'starfield') {
      const planetId = nextId.startsWith('star-planet-')
        ? nextId.replace(/^star-planet-/, '')
        : '';
      patch.focusedPlanetId = planetId;
      const nodes = this.data.starfieldSector === 1
        ? (this.data.starfieldOuterNodes || [])
        : (this.data.starfieldInnerNodes || []);
      const matchedNode = planetId ? nodes.find((node) => node.id === planetId) : null;
      if (matchedNode?.cardSummary) {
        patch.starfieldTargetCard = matchedNode.cardSummary;
      } else {
        patch.starfieldTargetCard = this._defaultStarfieldCard || this.data.starfieldTargetCard;
      }
    }
    const delta = diffStatePatch(this.data, patch);
    if (delta) {
      this.setData(delta);
    }
  },

  handleGazeConfirm(targetId) {
    if (!this.isGazeControlActive() || !targetId) return false;
    return this.activateTargetById(targetId, { fromGaze: true });
  },

  syncControlModeRuntime() {
    const mode = resolveControlMode(this._game);
    const controller = this.ensureGazeController();
    if (mode === 'temple') {
      controller.stop();
      this.setData({
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFallback: false,
        gazeFocusId: '',
        gazeFocusLabel: '',
      });
      this.renderAll();
      return false;
    }
    const viewport = normalizeViewport(
      this._viewport?.width || globalThis.innerWidth,
      this._viewport?.height || globalThis.innerHeight,
    );
    this._viewport = viewport;
    controller.setViewport(viewport.width, viewport.height);
    if (controller.active && !controller.fallback) {
      return true;
    }
    this._gazeFallbackNotified = false;
    return controller.start();
  },

  startSpatialMode() {
    return this.syncControlModeRuntime();
  },

  stopGazeMode() {
    if (this._gaze) {
      this._gaze.stop();
    }
  },

  stopSpatialMode() {
    this.stopGazeMode();
  },

  notifyGazeTransition() {
    this.invalidateGazeTargets();
    if (this._gaze && this._gaze.active) {
      this._gaze.requireMove();
    }
    if (this.data.gazeFocusId) {
      this.setData({ gazeFocusId: '', gazeFocusLabel: '' });
    }
  },

  recenterSpatial() {
    if (this._gaze && this._gaze.active) {
      this._gaze.recenter();
      this.showToast('视线准星已校准回正。');
      return;
    }
    this.showToast('当前为镜腿操控模式，无需校准视线。');
  },

  startClock() {
    this.stopClock();
    this._clockTimer = setInterval(() => {
      this.refreshFromClock();
    }, 1000);
    this._autosaveTimer = setInterval(() => {
      if (this._game) this.persist();
    }, 60 * 1000);
  },

  stopClock() {
    if (this._clockTimer) {
      clearInterval(this._clockTimer);
      this._clockTimer = null;
    }
    if (this._autosaveTimer) {
      clearInterval(this._autosaveTimer);
      this._autosaveTimer = null;
    }
  },

  clearToastTimer() {
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
  },

  clearBattleTimer() {
    if (this._battleTimer) {
      clearTimeout(this._battleTimer);
      this._battleTimer = null;
    }
  },

  clearSingleTapTimer() {
    if (this._singleTapTimer) {
      clearTimeout(this._singleTapTimer);
      this._singleTapTimer = null;
    }
    this._singleTapToken = (this._singleTapToken || 0) + 1;
  },

  cancelPendingTempleTap() {
    this.clearSingleTapTimer();
    this._pendingTapTargetId = '';
    this._pendingTapScreen = '';
    clearPendingTap(this._templeInputState);
  },

  scheduleSingleTap() {
    if (this.isGazeControlActive()) return;
    const now = Date.now();
    const lastNativeAt = Number(this._lastNativeTapAt) || 0;
    if (lastNativeAt && now - lastNativeAt <= KEY_AFTER_NATIVE_TAP_SUPPRESS_MS) {
      return;
    }
    this.clearSingleTapTimer();
    const token = this._singleTapToken;
    this._pendingTapTargetId = this._focusTargetId || '';
    this._pendingTapScreen = this.data.screen || '';
    this._singleTapTimer = setTimeout(() => {
      if (token !== this._singleTapToken) return;
      this._singleTapTimer = null;
      const targetId = this._pendingTapTargetId;
      const targetScreen = this._pendingTapScreen;
      this._pendingTapTargetId = '';
      this._pendingTapScreen = '';
      clearPendingTap(this._templeInputState);
      if (targetScreen && this.data.screen !== targetScreen) return;
      this.activateFocusedTarget(targetId);
    }, DOUBLE_TAP_WINDOW_MS);
  },

  applyTempleIntent(intent) {
    // Strict mode separation: when gaze control is active (not fallen back),
    // temple swipes and single taps must NOT hijack focus or trigger buttons.
    if (this.isGazeControlActive()) {
      if (intent.type === 'back') {
        this.goBack();
      }
      return;
    }
    if (intent.type === 'previous') {
      this.cancelPendingTempleTap();
      this.moveFocus(-1);
      return;
    }
    if (intent.type === 'next') {
      this.cancelPendingTempleTap();
      this.moveFocus(1);
      return;
    }
    if (intent.type === 'back' || (intent.type === 'tap' && intent.sequence === 'double')) {
      this.cancelPendingTempleTap();
      this.goBack();
      return;
    }
    if (intent.type === 'tap' && intent.sequence === 'single') {
      this.scheduleSingleTap();
    }
  },

  datasetEvent(dataset) {
    return {
      __fromFocusAction: true,
      currentTarget: { dataset },
      target: { dataset },
    };
  },

  isNativeTemplateTap(event) {
    return Boolean(event && typeof event === 'object' && !event.__fromFocusAction);
  },

  shouldIgnoreNativeTap(event, now = Date.now()) {
    if (!this.isNativeTemplateTap(event)) return false;
    // In active gaze control mode, native touch/tap should not bypass dwell confirmation.
    if (this.isGazeControlActive()) return true;
    if (this._singleTapTimer) return true;
    const lastKeyAt = Number(this._lastTempleKeyAt) || 0;
    if (lastKeyAt && now - lastKeyAt <= NATIVE_TAP_SUPPRESS_MS) return true;
    const lastExecAt = Number(this._lastActionExecutedAt) || 0;
    if (lastExecAt && now - lastExecAt <= ACTION_DEBOUNCE_MS) return true;
    this.cancelPendingTempleTap();
    this._lastNativeTapAt = now;
    this._lastActionExecutedAt = now;
    return false;
  },

  focusContextKey(screen = this.data.screen) {
    if (screen === 'planet') return `planet:${this.data.selectedPlanetId || ''}`;
    if (screen === 'mail-detail') return `mail-detail:${this.data.activeEventId || ''}`;
    if (screen === 'starfield') return `starfield:${normalizeSectorIndex(this.data.starfieldSector)}`;
    return screen || 'boot';
  },

  getFocusActions() {
    return {
      continueFromMenu: () => this.continueFromMenu(),
      toggleControlMode: () => this.toggleControlMode(),
      cycleTtsMode: () => this.cycleTtsMode(),
      toggleColonyUpkeep: () => this.toggleColonyUpkeep(),
      requestReset: () => this.requestReset(),
      requestExit: () => this.requestExit(),
      startColony: ({ planetId }) => this.startColony(this.datasetEvent({ planetId })),
      goBridgeZone: ({ zone }) => this.goBridgeZone(this.datasetEvent({ zone })),
      goMenu: () => this.goMenu(),
      goStarfield: () => this.goStarfield(),
      selectStarfieldSector: ({ sector }) => this.selectStarfieldSector(this.datasetEvent({ sector })),
      goMail: () => this.goMail(),
      goTravel: () => this.goTravel(),
      goTrade: () => this.goTrade(),
      goBack: () => this.goBack(),
      openPlanet: ({ planetId }) => this.openPlanet(this.datasetEvent({ planetId })),
      prepareExpedition: ({ planetId }) => this.prepareExpeditionForId(planetId),
      openColonize: () => this.openColonize(),
      confirmColonize: () => this.confirmColonize(),
      returnColony: () => this.returnColony(),
      buildFleet: () => this.buildFleet(),
      repairFleet: () => this.repairFleet(),
      openMailEvent: ({ eventId }) => this.openMailEvent(this.datasetEvent({ eventId })),
      selectMailOption: ({ optionIndex }) => this.selectMailOption(this.datasetEvent({ optionIndex })),
      toggleReadActiveMail: () => this.toggleReadActiveMail(),
      triggerVoiceListen: () => this.triggerVoiceListen(),
      tradeOffer: ({ offerId }) => this.tradeOffer(this.datasetEvent({ offerId })),
      adjustInvestment: ({ delta }) => this.adjustInvestment(this.datasetEvent({ delta })),
      confirmExpedition: () => this.confirmExpedition(),
      finishResult: () => this.finishResult(),
    };
  },

  getFocusTargets() {
    return buildFocusTargets(
      this.data.screen,
      this._game,
      this.data,
      this.getFocusActions(),
    );
  },

  resolveFocus(screen = this.data.screen) {
    const targets = this.getFocusTargets();
    const contextKey = this.focusContextKey(screen);
    const contextChanged = contextKey !== this._focusContextKey;
    let index = findFocusIndex(targets, this._focusTargetId);

    if (contextChanged) {
      this.cancelPendingTempleTap();
      index = findDefaultFocusIndex(targets);
    } else if (index < 0) {
      index = findDefaultFocusIndex(targets);
    }

    this._focusContextKey = contextKey;
    this._focusIndex = index;
    const target = index >= 0 ? targets[index] : null;
    this._focusTargetId = target ? target.id : '';
    return { targets, target, index };
  },

  moveFocus(delta) {
    if (this.isGazeControlActive()) return;
    const focus = this.resolveFocus();
    if (focus.targets.length === 0) {
      this.showToast('当前页面没有可执行操作。');
      return;
    }
    const nextIndex = focus.index < 0
      ? (delta < 0 ? focus.targets.length - 1 : findDefaultFocusIndex(focus.targets))
      : moveFocusIndex(focus.index, focus.targets.length, delta);
    const nextTarget = focus.targets[nextIndex];
    this._focusIndex = nextIndex;
    this._focusTargetId = nextTarget.id;
    this.renderAll();
  },

  activateTargetById(targetId, options = {}) {
    const now = Date.now();
    const lastExecAt = Number(this._lastActionExecutedAt) || 0;
    if (!options.fromGaze && lastExecAt && now - lastExecAt < ACTION_DEBOUNCE_MS) return false;
    const targets = this.getFocusTargets();
    const matched = targets.find((target) => target.id === targetId);
    if (!matched) return false;
    this._lastActionExecutedAt = now;
    const outcome = matched.run();
    return outcome === false ? false : true;
  },

  activateFocusedTarget(preferredTargetId = '') {
    const now = Date.now();
    const lastExecAt = Number(this._lastActionExecutedAt) || 0;
    if (lastExecAt && now - lastExecAt < ACTION_DEBOUNCE_MS) return;

    if (preferredTargetId && this.activateTargetById(preferredTargetId)) {
      return;
    }
    const focus = this.resolveFocus();
    if (!focus.target) {
      this.showToast('当前页面没有可执行操作。');
      return;
    }
    this._lastActionExecutedAt = now;
    focus.target.run();
  },

  refreshFromClock() {
    if (!this._game) return;
    const now = Date.now();
    const reconciled = Game.reconcileState(this._game, now);
    this._game = reconciled.state;
    let shouldPersist = reconciled.changed;

    if (reconciled.arrived) {
      this._selectedResult = this._game.lastBattleResult;
      this.showBattle();
      Game.persistState(this._game, localStorage);
      return;
    }

    if (this.data.screen === 'boot' || this.data.screen === 'battle') {
      if (shouldPersist) {
        Game.persistState(this._game, localStorage);
      }
      return;
    }

    if (this.data.screen !== 'result') {
      const ticker = Game.maybeAdvanceTicker(this._game, now);
      this._game = ticker.state;
      if (ticker.advanced) {
        shouldPersist = true;
        this._ambientTickerText = this._game.ticker.text;
      }
    }

    if (this.autoHarvest(now).ok) {
      shouldPersist = true;
    }

    if (shouldPersist) {
      Game.persistState(this._game, localStorage);
    }

    const screen = this.data.screen;
    const needsTickRender = shouldPersist
      || screen === 'travel'
      || screen === 'bridge-left'
      || (screen === 'bridge-center' && Boolean(this._game.fleet?.expedition));
    if (needsTickRender) {
      this.renderAll(now);
    }
  },

  persist() {
    const result = Game.persistState(this._game, localStorage);
    if (!result.ok) this.showToast(`存档失败：${result.message}`);
    return result.ok;
  },

  showToast(text) {
    this.clearToastTimer();
    this.setData({ toastText: text, toastVisible: true });
    this._toastTimer = setTimeout(() => {
      this.setData({ toastVisible: false });
      this._toastTimer = null;
    }, 2400);
  },

  setScreen(screen, direction = 'forward') {
    if (screen !== 'mail-detail') {
      this.stopMailNarration();
    }
    if (screen !== 'travel' && screen !== 'battle') {
      this.stopCutscene();
    }
    if (isBridgeZone(screen) && this.autoHarvest(Date.now()).ok) {
      this.persist();
    }
    if (isBridgeZone(screen)) {
      this._resumeScreen = screen;
    }
    this.notifyGazeTransition();
    this.setData({
      screen,
      activeNav: screen,
      transitionClass: direction === 'back' ? 'slide-in-left' : 'slide-in-right',
      returnArmed: false,
      resetArmed: false,
    });
    this.renderAll();
    this.syncCutsceneRuntime();
  },

  continueFromMenu(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    let screen = this._resumeScreen || (this._game.started ? 'bridge-left' : 'opening');
    if (screen === 'travel' && !this._game?.fleet?.expedition) {
      screen = 'bridge-center';
    }
    if (screen === 'result' && !this._selectedResult && !this._game?.lastBattleResult) {
      screen = 'bridge-center';
    }
    if (isBridgeZone(screen)) {
      this.goBridgeZone(this.datasetEvent({ zone: screen }));
      return;
    }
    if (screen === 'starfield') {
      this.goStarfield();
      return;
    }
    this.setScreen(screen, 'forward');
  },

  goMenu(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (isBridgeZone(this.data.screen)) {
      this._resumeScreen = this.data.screen;
    }
    this.setScreen('menu', 'back');
  },

  toggleColonyUpkeep(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const enabled = !this._game.settings.colonyUpkeepEnabled;
    this._game = Game.setColonyUpkeepEnabled(this._game, enabled);
    this.persist();
    this.renderAll();
    this.showToast(enabled
      ? '殖民地日常维持已开启。稳定度越低，消耗越高。'
      : '殖民地日常维持已关闭。');
  },

  toggleControlMode(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    this.cancelPendingTempleTap();
    const currentMode = resolveControlMode(this._game);
    const nextMode = currentMode === 'gaze' ? 'temple' : 'gaze';
    this._game = Game.setControlMode(this._game, nextMode);
    this.persist();

    if (nextMode === 'temple') {
      this.stopGazeMode();
      this.setData({
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFallback: false,
        gazeFocusId: '',
        gazeFocusLabel: '',
      });
      this.renderAll();
      this.showToast('已切换为镜腿操控：全程由镜腿上下滑与单击操作。');
      return;
    }

    const started = this.syncControlModeRuntime();
    this.renderAll();
    this.showToast(started
      ? '已切换为视线控制：转头瞄准目标停留一圈即可确认。'
      : '当前设备无可用传感器，暂由镜腿操控接管。');
  },

  toggleSpatialMode(event) {
    return this.toggleControlMode(event);
  },

  toggleGazeControl(event) {
    return this.toggleControlMode(event);
  },

  cycleTtsMode(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const next = Game.cycleTtsMode(this._game.settings.ttsMode);
    this._game = Game.setTtsMode(this._game, next);
    if (next === 'off') {
      this.stopMailNarration();
    }
    this.persist();
    this.renderAll();
    this.showToast(`语音播报已切换为：${TTS_MODE_LABELS[next]}。`);
  },

  toggleReadActiveMail(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const tts = this.ensureTts();
    if (this.data.ttsSpeaking) {
      this.stopMailNarration();
      this.showToast('已停止朗读。');
      return;
    }
    if (this._game?.settings?.ttsMode === 'off') {
      this.showToast('语音播报已关闭，请在主菜单开启。');
      return;
    }
    const mail = this.data.activeEvent;
    const text = mail?.ttsText || mail?.body || '';
    if (!text) {
      this.showToast('当前没有可朗读的邮件内容。');
      return;
    }
    tts.speakInterruptible(text, { voice: mail.voice, manual: true });
  },

  triggerVoiceListen(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (this._game?.settings?.voiceListenEnabled === false) {
      this.showToast('语音监听已关闭，可使用当前操控模式或唤醒词。');
      return;
    }
    const listener = this.ensureVoiceListen();
    if (listener.listening) {
      listener.stop();
      this.showToast('已停止语音聆听。');
      return;
    }
    this.stopMailNarration();
    const started = listener.start();
    if (started) {
      this.showToast('请说出指令（最长 6 秒）...');
    }
  },

  renderAll(now = Date.now()) {
    if (!this._game) return;
    this.invalidateGazeTargets();
    const focus = this.resolveFocus(this.data.screen);
    const patch = buildPageViewModel(
      this._game,
      {
        ...this.data,
        selectedResult: this._selectedResult,
      },
      focus,
      now,
    );
    if (this.data.screen === 'starfield' && !patch.focusedPlanetId && patch.starfieldTargetCard) {
      this._defaultStarfieldCard = patch.starfieldTargetCard;
    }
    if (this._renderedTickerAmbient !== this._ambientTickerText) {
      patch.tickerText = this._ambientTickerText;
      this._renderedTickerAmbient = this._ambientTickerText;
    }
    if (this.data.screen === 'expedition' && this.data.expeditionTarget) {
      const inv = buildInvestmentView(
        this._game,
        this.data.expeditionTarget.id,
        this.data.investment,
      );
      if (inv) Object.assign(patch, inv);
    }
    const delta = diffStatePatch(this.data, patch);
    if (delta) {
      this.setData(delta);
    }
  },

  renderInvestment() {
    if (!this._game || !this.data.expeditionTarget) return;
    const view = buildInvestmentView(
      this._game,
      this.data.expeditionTarget.id,
      this.data.investment,
    );
    if (view) {
      const delta = diffStatePatch(this.data, view);
      if (delta) this.setData(delta);
    }
  },

  goBridgeZone(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const rawZone = typeof event === 'string' ? event : eventDataset(event).zone;
    if (rawZone === 'menu') {
      this.goMenu();
      return;
    }
    if (this.data.screen === 'result') {
      if (this._game?.lastBattleResult) {
        this._game = Game.acknowledgeBattleResult(this._game);
        this.persist();
      }
      this._selectedResult = null;
      this.setData({ resultData: null });
    }
    if (!this._game || !this._game.started) {
      this.setScreen('opening', 'forward');
      return;
    }
    const zone = normalizeBridgeZone(rawZone, 'bridge-left');
    this._focusTargetId = '';
    this._focusContextKey = '';
    this.setScreen(zone, isBridgeZone(this.data.screen) ? 'forward' : 'back');
  },

  goOverview(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    this.goBridgeZone('bridge-left');
  },

  goFleet(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    this.goBridgeZone('bridge-right');
  },

  selectStarfieldSector(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const raw = typeof event === 'number' || typeof event === 'string'
      ? event
      : eventDataset(event).sector;
    const sector = normalizeSectorIndex(raw);
    if (sector === this.data.starfieldSector && this.data.screen === 'starfield') return;
    this.notifyGazeTransition();
    this._focusTargetId = '';
    this._focusContextKey = '';
    this.setData({
      starfieldSector: sector,
      focusedPlanetId: '',
    });
    this.renderAll();
  },

  goStarfield(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game.started) {
      this.showToast('先选择第一颗殖民地。');
      return;
    }
    const requestedId = typeof event === 'string'
      ? event
      : (eventDataset(event).planetId || '');
    const anchorPlanet = PLANET_BY_ID[requestedId]
      || (this.data.screen === 'planet' ? PLANET_BY_ID[this.data.selectedPlanetId] : null)
      || nextRecommendedPlanet(this._game, PLANETS)
      || PLANETS[0];
    const sector = planetSectorIndex(anchorPlanet.id);
    this._focusContextKey = '';
    this._focusTargetId = `star-planet-${anchorPlanet.id}`;
    this.notifyGazeTransition();
    this.setData({
      screen: 'starfield',
      activeNav: 'starfield',
      transitionClass: this.data.screen === 'planet' ? 'slide-in-left' : 'slide-in-right',
      starfieldSector: sector,
      focusedPlanetId: anchorPlanet.id,
      returnArmed: false,
    });
    this.renderAll();
  },

  goMap(event) {
    return this.goStarfield(event);
  },

  goMail(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game.started) {
      this.showToast('先选择第一颗殖民地。');
      return;
    }
    this.notifyGazeTransition();
    this.setData({
      screen: 'mail',
      activeNav: 'mail',
      activeEventId: '',
      transitionClass: 'slide-in-right',
    });
    this.renderAll();
  },

  goTravel(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game?.fleet?.expedition) return;
    this.notifyGazeTransition();
    this.setData({
      screen: 'travel',
      activeNav: 'travel',
      transitionClass: 'slide-in-right',
      travelData: buildTravelData(this._game, this._game.fleet.expedition, Date.now()),
    });
    this.renderAll();
    this.syncCutsceneRuntime();
  },

  goTrade(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game.started) return;
    this.notifyGazeTransition();
    this.setData({
      screen: 'trade',
      activeNav: 'trade',
      transitionClass: 'slide-in-right',
    });
    this.renderAll();
  },

  startColony(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const planetId = eventDataset(event).planetId;
    const result = Game.startGame(this._game, planetId, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.autoHarvest(Date.now());
    this.persist();
    this._resumeScreen = 'bridge-left';
    this.notifyGazeTransition();
    this.setData({
      screen: 'bridge-left',
      activeNav: 'bridge-left',
      transitionClass: 'slide-in-right',
    });
    this.showToast(result.message);
    this.renderAll();
  },

  claimOutput() {
    const result = this.autoHarvest(Date.now());
    if (!result.ok) {
      this.showToast('行星产出正在自动积累。');
      return;
    }
    this.persist();
    this.renderAll();
    this.showToast('本轮产出已自动入库。');
  },

  autoHarvest(now = Date.now()) {
    if (!this._game || !this._game.started) {
      return { ok: false, state: this._game };
    }
    if (!Game.getClaimWindow(this._game, now).ready) {
      return { ok: false, state: this._game };
    }
    const result = Game.claimAll(this._game, now);
    if (result.ok) {
      this._game = result.state;
      if (result.maintenanceShortage && !this.data.ttsSpeaking) {
        this.ensureTts().speakMaintenanceOverdue(now);
      }
    }
    return result;
  },

  buildFleet(event, options = {}) {
    if (this.shouldIgnoreNativeTap(event)) return false;
    const result = Game.buildShips(this._game);
    if (!result.ok) {
      this.showToast(result.message);
      if (options.fromVoiceCommand) {
        this.ensureTts().speakImmediate(2, '资源不足，无法建造。', { fromVoiceCommand: true });
      }
      return false;
    }
    this._game = result.state;
    this.persist();
    this.renderAll();
    this.showToast(result.message);
    this.ensureTts().speakImmediate(2, '已建造二十艘舰船。', { fromVoiceCommand: Boolean(options.fromVoiceCommand) });
    return true;
  },

  repairFleet(event, options = {}) {
    if (this.shouldIgnoreNativeTap(event)) return false;
    const result = Game.repairShips(this._game);
    if (!result.ok) {
      this.showToast(result.message);
      if (options.fromVoiceCommand) {
        this.ensureTts().speakImmediate(2, '当前无法维修。', { fromVoiceCommand: true });
      }
      return false;
    }
    this._game = result.state;
    this.persist();
    this.renderAll();
    this.showToast(result.message);
    this.ensureTts().speakImmediate(2, `已维修${result.repaired}艘舰船。`, { fromVoiceCommand: Boolean(options.fromVoiceCommand) });
    return true;
  },

  openStarfieldPlanet(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const planetId = eventDataset(event).planetId || this.data.focusedPlanetId;
    if (!planetId) return;
    this.openPlanet(this.datasetEvent({ planetId }));
  },

  openPlanet(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const planetId = eventDataset(event).planetId;
    if (!PLANET_BY_ID[planetId]) return;
    this.notifyGazeTransition();
    this.setData({
      screen: 'planet',
      selectedPlanetId: planetId,
      activeNav: 'planet',
      transitionClass: 'slide-in-right',
      returnArmed: false,
    });
    this.renderAll();
  },

  openColonize(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const planet = PLANET_BY_ID[this.data.selectedPlanetId];
    if (!planet || planet.originOwner !== 'unowned') {
      this.showToast('该行星不需要殖民。');
      return;
    }
    this.notifyGazeTransition();
    this.setData({
      screen: 'colonize',
      colonizeTarget: { id: planet.id, name: planet.name },
      activeNav: 'colonize',
      transitionClass: 'slide-in-right',
    });
    this.renderAll();
  },

  confirmColonize(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this.data.colonizeTarget) return;
    const targetId = this.data.colonizeTarget.id;
    const result = Game.colonizePlanet(this._game, targetId, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.persist();
    this._selectedResult = result.result;
    this.setData({
      colonizeTarget: null,
      selectedPlanetId: targetId,
    });
    this.showColonizeCutscene();
  },

  showColonizeCutscene() {
    if (!this._selectedResult) return;
    this.stopMailNarration();
    this.clearBattleTimer();
    this.notifyGazeTransition();
    const result = this._selectedResult;
    this.setData({
      screen: 'battle',
      transitionClass: 'slide-in-right',
      battleKind: 'colonize',
      battleStageClass: result.cgType,
      battleSignal: result.won ? 'COLONY DEPLOY · 殖民船轨道着陆中' : 'COLONY ABORT · 强行着陆失稳',
      battleTargetName: result.targetName,
      battleTitle: result.title,
      battleSubtitle: result.won
        ? `${result.targetName} · 投入 ${result.investment} 舰转化殖民设施`
        : `${result.targetName} · 强行着陆折损 ${result.lostShips} 舰`,
    });
    this.renderAll();
    this.syncCutsceneRuntime();
    this._battleTimer = setTimeout(() => {
      this.openResult();
    }, 3600);
  },

  prepareExpedition(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const planetId = event && eventDataset(event).planetId
      ? eventDataset(event).planetId
      : this.data.selectedPlanetId;
    this.prepareExpeditionForId(planetId);
  },

  prepareExpeditionForId(planetId) {
    const planet = PLANET_BY_ID[planetId];
    if (!planet || !planet.hostile) {
      this.showToast('该行星不是军事目标。');
      return;
    }
    const max = Game.getMaxInvestment(this._game);
    const preferred = Math.min(planet.recommended, max);
    this.notifyGazeTransition();
    this.setData({
      screen: 'expedition',
      selectedPlanetId: planetId,
      expeditionTarget: { id: planet.id, name: planet.name },
      investment: preferred,
      activeNav: 'expedition',
      transitionClass: 'slide-in-right',
    });
    this.renderAll();
  },

  adjustInvestment(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const delta = Number(eventDataset(event).delta || 0);
    const max = Game.getMaxInvestment(this._game);
    const next = Game.adjustExpeditionInvestment(this.data.investment, delta, max);
    if (next === this.data.investment) {
      this.showToast(delta < 0 ? '已达到最低投入。' : '已达到可用舰船上限。');
      return;
    }
    this.setData({ investment: next });
    this.renderAll();
  },

  confirmExpedition(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this.data.expeditionTarget) return;
    if (this.data.investment <= 0) {
      this.showToast('请至少投入 1 艘舰船（步进 10，不足 10 艘时可投入全部可用上限）。');
      return;
    }
    const result = Game.startExpedition(
      this._game,
      this.data.expeditionTarget.id,
      this.data.investment,
      Date.now(),
    );
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.persist();
    const targetName = this.data.expeditionTarget.name;
    this.notifyGazeTransition();
    this.setData({
      screen: 'travel',
      activeNav: 'travel',
      transitionClass: 'slide-in-right',
      travelData: buildTravelData(this._game, result.expedition, Date.now()),
    });
    this._resumeScreen = 'travel';
    this.renderAll();
    this.syncCutsceneRuntime();
    this.showToast(result.message);
    this.ensureTts().speakImmediate(
      0,
      formatExpeditionDepartureTts(targetName, result.expedition.durationSeconds),
    );
  },

  showBattle() {
    if (!this._selectedResult) return;
    this.stopMailNarration();
    this.clearBattleTimer();
    this.notifyGazeTransition();
    const result = this._selectedResult;
    this.setData({
      screen: 'battle',
      transitionClass: 'slide-in-right',
      battleKind: 'battle',
      battleStageClass: result.cgType,
      battleSignal: 'FLEET CONTACT · 轨道交火中',
      battleTargetName: result.targetName,
      battleTitle: result.title,
      battleSubtitle: `${result.targetName} · 投入 ${result.investment} / 战损 ${result.lostShips}`,
    });
    this.renderAll();
    this.syncCutsceneRuntime();
    this._battleTimer = setTimeout(() => {
      this.openResult();
    }, 4200);
  },

  openResult() {
    this.clearBattleTimer();
    this.stopCutscene();
    this.notifyGazeTransition();
    this._resumeScreen = 'bridge-center';
    this.setData({
      screen: 'result',
      transitionClass: 'slide-in-right',
      resultData: this._selectedResult
        ? resultModel(this._selectedResult, this._game)
        : this.data.resultData,
    });
    this.renderAll();
    if (this._selectedResult) {
      this.ensureTts().speakImmediate(
        0,
        formatBattleResultTts(this._selectedResult, Boolean(this._game?.completedAt)),
      );
    }
  },

  finishResult(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    this.stopCutscene();
    if (this._game?.lastBattleResult) {
      this._game = Game.acknowledgeBattleResult(this._game);
      this.persist();
    }
    const finished = this._selectedResult;
    this._selectedResult = null;
    this._resumeScreen = 'bridge-center';
    this.setData({ resultData: null });
    if (finished && finished.kind === 'colonize' && finished.targetId && PLANET_BY_ID[finished.targetId]) {
      this.setData({ selectedPlanetId: finished.targetId });
      this.setScreen('planet', 'back');
      return;
    }
    this._focusTargetId = '';
    this._focusContextKey = '';
    this.setScreen('bridge-center', 'back');
  },

  openMailEvent(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const eventId = eventDataset(event).eventId;
    const mail = this._game.pendingEvents.find((item) => item.id === eventId);
    if (!mail) return;
    this.stopMailNarration();
    this.notifyGazeTransition();
    this._focusTargetId = 'mail-option-0';
    this._focusContextKey = '';
    this.setData({
      screen: 'mail-detail',
      activeEventId: eventId,
      activeEvent: mail,
      selectedOptionIndex: -1,
      activeNav: 'mail',
      transitionClass: 'slide-in-right',
    }, () => this.renderAll());
    if (this._game?.settings?.ttsMode === 'full' && mail.ttsText) {
      this.ensureTts().speakInterruptible(mail.ttsText, { voice: mail.voice, manual: false });
    }
  },

  selectMailOption(event, options = {}) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const index = Number(eventDataset(event).optionIndex);
    const activeEvent = this.data.activeEvent;
    if (!activeEvent || !activeEvent.options[index]) return;
    const chosenOption = activeEvent.options[index];
    this.stopMailNarration();
    const result = Game.chooseEvent(this._game, activeEvent.id, index, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.persist();
    this.notifyGazeTransition();
    this.setData({
      screen: 'mail',
      activeEventId: '',
      activeEvent: null,
      selectedOptionIndex: -1,
      transitionClass: 'slide-in-left',
    });
    this.renderAll();
    this.showToast(result.message);
    if (options.fromVoiceCommand) {
      this.ensureTts().speakImmediate(2, `已执行${chosenOption.label}。`, { fromVoiceCommand: true });
    }
  },

  tradeOffer(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const offerId = eventDataset(event).offerId;
    const result = Game.tradeResources(this._game, offerId);
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.persist();
    this.renderAll();
    this.showToast(result.message);
  },

  returnColony(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this.data.selectedPlanetId) return;
    if (!this.data.returnArmed) {
      this.setData({ returnArmed: true });
      this.renderAll();
      this.showToast('再次确认：归还后停止该行星产出。');
      return;
    }
    const result = Game.returnColony(this._game, this.data.selectedPlanetId);
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.persist();
    this.setData({ returnArmed: false, screen: 'planet' });
    this.renderAll();
    this.showToast(result.message);
  },

  requestReset(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this.data.resetArmed) {
      this.setData({ resetArmed: true });
      this.renderAll();
      this.showToast('再次确认：将清空当前存档。');
      return;
    }
    Game.resetSavedState(localStorage);
    this.stopCutscene();
    this.clearBattleTimer();
    this._game = Game.createDefaultState(Date.now());
    this._selectedResult = null;
    this.notifyGazeTransition();
    this.setData({
      screen: 'opening',
      selectedPlanetId: '',
      expeditionTarget: null,
      activeEventId: '',
      resetArmed: false,
      travelData: null,
      resultData: null,
      transitionClass: 'slide-in-right',
    });
    this._resumeScreen = 'opening';
    this.renderAll();
    this.syncControlModeRuntime();
    this.showToast('存档已重置。');
  },

  requestExit(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this.persist()) return;
    if (typeof window !== 'undefined' && typeof window.close === 'function') {
      window.close();
      return;
    }
    this.renderAll();
    this.showToast('当前环境不支持退出游戏。');
  },

  goBack(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const screen = this.data.screen;
    if (screen === 'boot' || screen === 'menu' || screen === 'battle') return;
    this.stopMailNarration();
    if (screen === 'mail-detail') {
      this.notifyGazeTransition();
      this.setData({
        screen: 'mail',
        activeEventId: '',
        selectedOptionIndex: -1,
        transitionClass: 'slide-in-left',
      });
      this.renderAll();
      return;
    }
    if (screen === 'mail') {
      this.goBridgeZone('bridge-left');
      return;
    }
    if (screen === 'planet') {
      this.goStarfield(this.data.selectedPlanetId);
      return;
    }
    if (screen === 'colonize' || screen === 'expedition') {
      this.setScreen('planet', 'back');
      return;
    }
    if (screen === 'starfield') {
      this.goBridgeZone('bridge-center');
      return;
    }
    if (screen === 'trade') {
      this.goBridgeZone('bridge-right');
      return;
    }
    if (screen === 'travel') {
      this.goBridgeZone('bridge-center');
      return;
    }
    if (screen === 'result') {
      this.finishResult();
      return;
    }
    if (isBridgeZone(screen) || screen === 'opening') {
      if (isBridgeZone(screen)) this._resumeScreen = screen;
      this.setScreen('menu', 'back');
      return;
    }
    this.goBridgeZone('bridge-left');
  },

  onHeadGesture() {
    // Head gestures are intentionally disabled; interaction follows active mode strictly.
  },

  onKeyDown(event) {
    const now = Date.now();
    const intent = templeIntent(event, 'down', this._templeInputState, now);
    if (!intent) return;
    this._lastTempleKeyAt = now;
    if (event.preventDefault) event.preventDefault();
    if (intent.type === 'consume') return;
    this.applyTempleIntent(intent);
  },

  onKeyUp(event) {
    const now = Date.now();
    const intent = templeIntent(event, 'up', this._templeInputState, now);
    if (!intent) return;
    this._lastTempleKeyAt = now;
    if (event.preventDefault) event.preventDefault();
    if (intent.type === 'consume') return;
    this.applyTempleIntent(intent);
  },

  executeVoiceText(text) {
    const command = parseVoiceCommand(text, {
      screen: this.data.screen,
      activeEvent: this.data.activeEvent,
    });
    if (!command || command.type === 'blocked-battle') {
      return false;
    }
    const fromVoiceCommand = true;

    if (command.type === 'tts-stop') {
      this.stopMailNarration();
      this.showToast('已停止朗读。');
      return true;
    }
    if (command.type === 'tts-read') {
      if (this.data.screen === 'mail-detail') {
        this.toggleReadActiveMail();
        return true;
      }
      const firstMail = this._game?.pendingEvents?.[0];
      if (firstMail) {
        this.openMailEvent(this.datasetEvent({ eventId: firstMail.id }));
        if (this._game?.settings?.ttsMode === 'critical' && firstMail.ttsText) {
          this.ensureTts().speakInterruptible(firstMail.ttsText, { voice: firstMail.voice, manual: true });
        }
        return true;
      }
      this.showToast('当前没有待处理邮件。');
      return true;
    }
    if (command.type === 'mail-option') {
      if (this.data.screen === 'mail-detail' && this.data.activeEvent?.options?.[command.optionIndex]) {
        this.selectMailOption(this.datasetEvent({ optionIndex: command.optionIndex }), { fromVoiceCommand });
        return true;
      }
      this.showToast('请先打开一封邮件再选择选项。');
      return true;
    }
    if (command.type === 'confirm-expedition') {
      if (this.data.screen === 'expedition') {
        this.confirmExpedition();
        return true;
      }
      return false;
    }
    if (command.type === 'maximize-investment') {
      if (this.data.screen === 'expedition') {
        const max = Game.getMaxInvestment(this._game);
        this.setData({ investment: max });
        this.renderInvestment();
        this.renderAll();
        this.ensureTts().speakImmediate(2, `已设为最大投入${max}艘。`, { fromVoiceCommand });
        return true;
      }
      return false;
    }
    if (command.type === 'adjust-investment') {
      if (this.data.screen === 'expedition') {
        this.adjustInvestment(this.datasetEvent({ delta: command.delta }));
        return true;
      }
      return false;
    }
    if (command.type === 'attack-planet') {
      this.prepareExpeditionForId(command.planetId);
      this.ensureTts().speakImmediate(2, `准备进攻${command.planetName}。`, { fromVoiceCommand });
      return true;
    }
    if (command.type === 'attack-missing-target') {
      this.showToast('请说出目标行星名。');
      return false;
    }
    if (command.type === 'colonize-planet') {
      const planet = PLANET_BY_ID[command.planetId];
      if (planet && planet.originOwner === 'unowned' && this._game?.planets?.[planet.id]?.owner !== 'player') {
        this.setData({ selectedPlanetId: planet.id });
        this.openColonize();
        this.ensureTts().speakImmediate(2, `准备殖民${planet.name}。`, { fromVoiceCommand });
        return true;
      }
      this.goStarfield(command.planetId);
      return true;
    }
    if (command.type === 'colonize-current') {
      if (this.data.screen === 'colonize') {
        this.confirmColonize();
        return true;
      }
      if (this.data.screen === 'planet') {
        this.openColonize();
        return true;
      }
      return false;
    }
    if (command.type === 'aim-next') {
      this.goStarfield();
      return true;
    }
    if (command.type === 'aim-planet') {
      this.goStarfield(command.planetId);
      this.ensureTts().speakImmediate(2, `已定位${command.planetName}。`, { fromVoiceCommand });
      return true;
    }
    if (command.type === 'build-fleet') {
      this.buildFleet(null, { fromVoiceCommand });
      return true;
    }
    if (command.type === 'repair-fleet') {
      this.repairFleet(null, { fromVoiceCommand });
      return true;
    }
    if (command.type === 'claim-output') {
      this.claimOutput();
      return true;
    }
    if (command.type === 'nav-starfield') {
      this.goStarfield();
      return true;
    }
    if (command.type === 'nav-bridge') {
      this.goBridgeZone(command.zone);
      return true;
    }
    if (command.type === 'nav-trade') {
      this.goTrade();
      return true;
    }
    if (command.type === 'nav-mail') {
      this.goMail();
      return true;
    }
    if (command.type === 'nav-menu') {
      this.stopMailNarration();
      this.goMenu();
      return true;
    }
    if (command.type === 'recenter') {
      this.recenterSpatial();
      return true;
    }
    if (command.type === 'back') {
      this.goBack();
      return true;
    }
    if (command.type === 'exit') {
      this.stopVoiceResources();
      this.requestExit();
      return true;
    }
    return false;
  },

  onVoiceWakeup(event) {
    const parts = [event?.text, event?.keyword];
    if (event?.detail) parts.push(event.detail.text, event.detail.keyword);
    const text = parts.filter(Boolean).join(' ');
    const handled = this.executeVoiceText(text);
    if (handled && event?.preventDefault) event.preventDefault();
  },
};
</script>

<page>
  <view class="app-shell {{isGazeControl ? 'mode-gaze' : 'mode-temple'}}">
    <!-- Static 0-FPS Cockpit HUD Canopy Overlay (Zero-Canvas Instant PNG) -->
    <view class="cockpit-bg-layer">
      <image class="cockpit-frame-img" src="/assets/hud/cockpit-frame.png" mode="scaleToFill" style="width: {{canvasWidth}}px; height: {{canvasHeight}}px;"></image>
    </view>

    <view ink:if="{{showTicker}}" class="telemetry-row">
      <text class="telemetry-copy">{{tickerText}}</text>
    </view>

    <view ink:if="{{showBridgeTabs}}" class="bridge-strip">
      <button ink:for="{{bridgeTabs}}" class="{{item.baseClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}" data-zone="{{item.id}}" bindtap="goBridgeZone">
        <text>{{item.focusId == focusTargetId ? '▶ ' : ''}}{{item.label}}</text>
      </button>
    </view>

    <view ink:if="{{showResources}}" class="resource-strip">
      <view ink:for="{{resourceItems}}" class="resource-cell">
        <image class="iso-icon iso-icon-sm" src="{{item.icon}}" mode="aspectFit"></image>
        <text class="resource-key">{{item.label}}</text>
        <text class="{{item.className}}">{{item.value}}</text>
      </view>
    </view>

    <scroll-view scroll-y="true" class="viewport">
      <view ink:if="{{screen == 'boot'}}" class="screen screen-fill" style="height: {{viewportHeight}}px;">
        <view class="boot-screen">
          <text class="boot-title">英仙座远航</text>
          <text class="boot-caption">全息舰桥控制系统就绪中</text>
          <view class="boot-progress-track">
            <view class="boot-progress-fill"></view>
          </view>
        </view>
      </view>

      <view ink:if="{{screen == 'menu'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="menu-header">
          <text class="menu-eyebrow">本地远征存档 · {{isGazeControl ? '视线控制模式' : '镜腿操控模式'}}</text>
          <view class="menu-title-row">
            <image class="iso-icon iso-icon-md" src="/assets/icons/iso-star.png" mode="aspectFit"></image>
            <text class="menu-title">英仙座远航</text>
          </view>
          <text class="menu-status">{{menuStatus}}</text>
          <text class="menu-note">离线最多累计 30 分钟 · 稳定度越低维持越高</text>
        </view>
        <view class="menu-actions">
          <button class="action-button menu-btn primary {{focusTargetId == 'menu-continue' ? 'focused' : ''}}" bindtap="continueFromMenu">
            <text>{{focusTargetId == 'menu-continue' ? '▶ ' : ''}}{{menuPrimaryLabel}}</text>
          </button>
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-control-toggle' ? 'focused' : ''}}" bindtap="toggleControlMode">
            <text>{{focusTargetId == 'menu-control-toggle' ? '▶ ' : ''}}{{menuControlLabel}}</text>
          </button>
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-tts-toggle' ? 'focused' : ''}}" bindtap="cycleTtsMode">
            <text>{{focusTargetId == 'menu-tts-toggle' ? '▶ ' : ''}}{{menuTtsLabel}}</text>
          </button>
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-colony-upkeep' ? 'focused' : ''}}" bindtap="toggleColonyUpkeep">
            <text>{{focusTargetId == 'menu-colony-upkeep' ? '▶ ' : ''}}{{menuUpkeepLabel}}</text>
          </button>
        </view>
        <view ink:if="{{menuStarted}}" class="menu-actions-tail">
          <button class="menu-btn {{resetArmed ? 'action-button primary' : 'action-button quiet'}} {{focusTargetId == 'menu-reset' ? 'focused' : ''}}" bindtap="requestReset">
            <text>{{focusTargetId == 'menu-reset' ? '▶ ' : ''}}{{menuRestartLabel}}</text>
          </button>
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-exit' ? 'focused' : ''}}" bindtap="requestExit">
            <text>{{focusTargetId == 'menu-exit' ? '▶ ' : ''}}退出游戏</text>
          </button>
        </view>
        <button ink:if="{{menuStarted == false}}" class="action-button menu-exit-solo quiet {{focusTargetId == 'menu-exit' ? 'focused' : ''}}" bindtap="requestExit">
          <text>{{focusTargetId == 'menu-exit' ? '▶ ' : ''}}退出游戏</text>
        </button>
      </view>

      <view ink:if="{{screen == 'opening'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">建立第一座殖民地</text>
          <text class="screen-kicker">选择初始据点</text>
        </view>
        <text class="screen-copy opening-copy-bar">{{isGazeControl ? '瞄准初始行星停留一圈确认并进入左舷舰桥。' : '镜腿上下滑选择初始行星，单击确认进入左舷舰桥。'}}</text>
        <view class="opening-list">
          <button ink:for="{{openingPlanets}}" class="{{item.baseClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}" data-planet-id="{{item.id}}" bindtap="startColony">
            <text class="planet-index">{{item.focusId == focusTargetId ? '▶' : item.ordinal}}</text>
            <view class="opening-copy">
              <text class="opening-name">{{item.name}}</text>
              <text class="opening-flavor">{{item.flavor}}</text>
            </view>
            <text class="opening-outputs">{{item.outputs}}</text>
            <text class="planet-enter">{{item.focusId == focusTargetId ? '●' : '›'}}</text>
          </button>
        </view>
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'opening-back' ? 'focused' : ''}}" bindtap="goMenu">
            <text>{{focusTargetId == 'opening-back' ? '▶ ' : ''}}返回主菜单</text>
          </button>
        </view>
      </view>

      <!-- Three-Pane Horizontal Slide Bridge (Smooth translateX transition; no head-turn locking) -->
      <view ink:if="{{isBridge}}" class="bridge-viewport" style="height: {{viewportHeight}}px;">
        <view class="bridge-track" style="width: {{bridgeTrackWidth}}px; transform: translateX({{bridgeTrackX}}px);">
          <!-- Pane 0: Bridge Left (Colony Overview & Mail) -->
          <view class="bridge-pane" style="width: {{viewportWidth}}px;">
            <view class="screen screen-fill">
              <view class="screen-head">
                <text class="screen-title">左舷 · 殖民总览</text>
                <text class="screen-kicker">{{totalOwned}}/10 行星</text>
              </view>
              <view class="harvest-status">
                <view class="claim-copy">
                  <text class="claim-title">行星产出自动入库</text>
                  <text class="claim-meta">{{totalOwned}} 颗己方星 · {{autoHarvestStatus}}</text>
                  <text class="claim-meta">{{colonyUpkeepLine}}</text>
                </view>
                <text class="claim-auto-status">自动</text>
              </view>
              <button class="mail-entry {{focusTargetId == 'bridge-left-mail' ? 'focused' : ''}}" bindtap="goMail">
                <image class="iso-icon iso-icon-md" src="/assets/icons/iso-mail.png" mode="aspectFit"></image>
                <text class="mail-entry-label">{{focusTargetId == 'bridge-left-mail' ? '▶ ' : ''}}殖民邮件 · {{mailPending}} 封待处理</text>
                <text class="planet-enter">{{focusTargetId == 'bridge-left-mail' ? '●' : '›'}}</text>
              </button>
              <view class="bridge-next-row">
                <text class="screen-meta bridge-next-meta">下一目标 · {{nextObjective}}</text>
              </view>
              <text ink:if="{{maintenanceWarning}}" class="objective-line">[!] 维持资源不足，建造与维修已锁定。</text>
            </view>
          </view>

          <!-- Pane 1: Bridge Center (Starfield Command Hub) -->
          <view class="bridge-pane" style="width: {{viewportWidth}}px;">
            <view class="screen screen-fill">
              <view class="screen-head">
                <text class="screen-title">中枢 · 星域指挥</text>
                <text class="screen-kicker">{{totalOwned}}/10 行星</text>
              </view>
              <view class="bridge-metrics-row">
                <view class="bridge-metric">
                  <text class="bridge-metric-key">已占领</text>
                  <text class="bridge-metric-val">{{totalOwned}}/10</text>
                </view>
                <view class="bridge-metric">
                  <text class="bridge-metric-key">可用舰船</text>
                  <text class="bridge-metric-val">{{availableShips}}</text>
                </view>
                <view class="bridge-metric">
                  <text class="bridge-metric-key">待办邮件</text>
                  <text class="bridge-metric-val">{{mailPending}}/3</text>
                </view>
              </view>
              <view ink:if="{{hasActiveExpedition}}" class="bridge-objective-panel">
                <text class="bridge-objective-kicker">远征航行中 · 剩余 {{travelData.secondsLeft}} 秒</text>
                <text class="bridge-objective-title">目标：{{travelData.targetName}} ({{travelData.progress}}%)</text>
                <view class="travel-track">
                  <view class="travel-progress" style="width: {{travelData.progress}}%;"></view>
                </view>
              </view>
              <view ink:if="{{hasActiveExpedition == false}}" class="bridge-objective-panel">
                <text class="bridge-objective-kicker">下一战略目标</text>
                <text class="bridge-objective-title">{{nextObjectiveTitle}}</text>
                <text class="bridge-objective-meta">{{nextObjectiveMeta}}</text>
              </view>
              <button class="action-button primary bridge-hero-btn {{focusTargetId == 'bridge-center-starfield' ? 'focused' : ''}}" bindtap="goStarfield">
                <image class="iso-icon iso-icon-md" src="/assets/icons/iso-star.png" mode="aspectFit"></image>
                <text>{{focusTargetId == 'bridge-center-starfield' ? '▶ ' : ''}}[ 展开全息星域 ]</text>
              </button>
              <view class="bridge-center-subrow {{hasActiveExpedition ? 'dual' : 'single-right'}}">
                <button ink:if="{{hasActiveExpedition}}" class="action-button quiet bridge-sub-btn {{focusTargetId == 'bridge-center-travel' ? 'focused' : ''}}" bindtap="goTravel">
                  <text>{{focusTargetId == 'bridge-center-travel' ? '▶ ' : ''}}航行详情</text>
                </button>
                <button class="action-button quiet bridge-sub-btn {{hasActiveExpedition ? '' : 'bridge-voice-btn'}} {{focusTargetId == 'bridge-voice-listen' ? 'focused' : ''}}" bindtap="triggerVoiceListen">
                  <text>{{focusTargetId == 'bridge-voice-listen' ? '▶ ' : ''}}{{voiceListening ? '聆听中...' : '语音指令'}}</text>
                </button>
              </view>
            </view>
          </view>

          <!-- Pane 2: Bridge Right (Fleet & Trade) -->
          <view class="bridge-pane" style="width: {{viewportWidth}}px;">
            <view class="screen screen-fill">
              <view class="screen-head">
                <text class="screen-title">右舷 · 舰队贸易</text>
                <text class="screen-kicker">科研 {{researchValue}} · 成本 {{researchCostLabel}}</text>
              </view>
              <view class="fleet-hero">
                <image class="iso-icon iso-icon-lg" src="/assets/icons/iso-ships.png" mode="aspectFit"></image>
                <text class="fleet-hero-number">{{availableShips}}</text>
                <text class="fleet-hero-copy">总量 {{totalShips}} · {{fleetDamageLabel}}</text>
              </view>
              <view class="fleet-action-row-3">
                <button class="action-button primary fleet-btn {{focusTargetId == 'bridge-right-build' ? 'focused' : ''}}" bindtap="buildFleet">
                  <text>{{focusTargetId == 'bridge-right-build' ? '▶ ' : ''}}建造 20</text>
                </button>
                <button class="action-button fleet-btn {{focusTargetId == 'bridge-right-repair' ? 'focused' : ''}}" bindtap="repairFleet">
                  <text>{{focusTargetId == 'bridge-right-repair' ? '▶ ' : ''}}维修 10</text>
                </button>
                <button class="action-button quiet fleet-btn {{focusTargetId == 'bridge-right-trade' ? 'focused' : ''}}" bindtap="goTrade">
                  <text>{{focusTargetId == 'bridge-right-trade' ? '▶ ' : ''}}阵营贸易</text>
                </button>
              </view>
              <view class="fleet-meta-block">
                <text class="fleet-cost-inline">建造：{{buildCostLine}}</text>
                <text class="fleet-cost-inline">维修：{{repairCostLine}}</text>
                <text class="fleet-cost-inline">阵营关系：{{relationLine}}</text>
                <text ink:if="{{maintenanceWarning}}" class="objective-line">[!] 维持资源不足，建造与维修已锁定。</text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- Dual-Sector Horizontal-Slide Starfield (5 + 5 Planets; Zero Neck Strain) -->
      <view ink:if="{{screen == 'starfield'}}" class="screen screen-fill starfield-screen {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="starfield-nav">
          <button class="starfield-nav-btn {{starfieldSector == 0 ? 'active' : ''}} {{focusTargetId == 'starfield-sector-0' ? 'focused' : ''}}" data-sector="0" bindtap="selectStarfieldSector">
            <text>{{focusTargetId == 'starfield-sector-0' ? '▶ ' : ''}}{{starfieldSectorLabels[0]}}</text>
          </button>
          <button class="starfield-nav-btn {{starfieldSector == 1 ? 'active' : ''}} {{focusTargetId == 'starfield-sector-1' ? 'focused' : ''}}" data-sector="1" bindtap="selectStarfieldSector">
            <text>{{focusTargetId == 'starfield-sector-1' ? '▶ ' : ''}}{{starfieldSectorLabels[1]}}</text>
          </button>
          <button class="starfield-nav-btn quiet {{focusTargetId == 'starfield-back' ? 'focused' : ''}}" data-zone="bridge-center" bindtap="goBridgeZone">
            <text>{{focusTargetId == 'starfield-back' ? '▶ ' : ''}}◄ 返回舰桥</text>
          </button>
        </view>

        <view class="starfield-stage" style="height: {{starfieldStageHeight}}px;">
          <image
            class="starfield-bg-img"
            src="/assets/hud/starfield-disc.png"
            mode="scaleToFill"
            style="width: {{starfieldStageWidth}}px; height: {{starfieldStageHeight}}px;"
          ></image>
          <text class="starfield-sector-code">{{starfieldSector == 1 ? 'SEC-02 · DEEP RIM // ORBITAL PROJECTION' : 'SEC-01 · ELEV 30° // ORBITAL PROJECTION'}}</text>
          <view class="starfield-track" style="width: {{starfieldTrackWidth}}px; height: {{starfieldStageHeight}}px; transform: translateX({{starfieldTrackX}}px);">
            <view class="starfield-sector-pane" style="width: {{starfieldStageWidth}}px; height: {{starfieldStageHeight}}px;">
              <view
                ink:for="{{starfieldInnerNodes}}"
                class="{{item.baseNodeClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}"
                style="{{item.boxStyle}}"
                data-planet-id="{{item.id}}"
                bindtap="openStarfieldPlanet"
              >
                <view class="star-node-top">
                  <image class="star-holo-icon" src="{{item.holoIcon}}" mode="aspectFit"></image>
                  <text class="star-glyph">{{item.shortTag}}</text>
                </view>
                <text class="star-name">{{item.name}}</text>
              </view>
            </view>
            <view class="starfield-sector-pane" style="width: {{starfieldStageWidth}}px; height: {{starfieldStageHeight}}px;">
              <view
                ink:for="{{starfieldOuterNodes}}"
                class="{{item.baseNodeClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}"
                style="{{item.boxStyle}}"
                data-planet-id="{{item.id}}"
                bindtap="openStarfieldPlanet"
              >
                <view class="star-node-top">
                  <image class="star-holo-icon" src="{{item.holoIcon}}" mode="aspectFit"></image>
                  <text class="star-glyph">{{item.shortTag}}</text>
                </view>
                <text class="star-name">{{item.name}}</text>
              </view>
            </view>
          </view>
        </view>

        <view class="starfield-card {{focusedPlanetId ? 'locked' : ''}}">
          <text class="starfield-card-text">{{starfieldTargetCard}}</text>
        </view>
      </view>

      <!-- Planet Detail Screen -->
      <view ink:if="{{screen == 'planet'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">{{selectedPlanet.symbol}} {{selectedPlanet.name}}</text>
          <text class="screen-kicker">{{selectedPlanet.owner}} · {{selectedPlanet.marker}}</text>
        </view>
        <view class="detail-clean">
          <text class="detail-clean-copy">{{selectedPlanet.flavor}}</text>
          <view class="detail-clean-stats">
            <view class="detail-clean-stat">
              <text class="detail-clean-key">每分钟产出</text>
              <text class="detail-clean-value">{{selectedPlanet.output}}</text>
            </view>
            <view class="detail-clean-stat">
              <text class="detail-clean-key">稳定度</text>
              <text class="detail-clean-value">{{selectedPlanet.stability}}</text>
            </view>
            <view class="detail-clean-stat">
              <text class="detail-clean-key">科研值</text>
              <text class="detail-clean-value">{{selectedPlanet.researchValue}} / 100</text>
            </view>
            <view ink:if="{{selectedPlanet.isOwned}}" class="detail-clean-stat">
              <text class="detail-clean-key">每分钟维持</text>
              <text class="detail-clean-value">{{selectedPlanet.upkeepLabel}} · {{selectedPlanet.upkeepMeta}}</text>
            </view>
            <view class="detail-clean-stat">
              <text class="detail-clean-key">{{selectedPlanet.requirementLabel}}</text>
              <text class="detail-clean-value">{{selectedPlanet.recommendedLabel}}</text>
            </view>
          </view>
        </view>
        <view class="screen-bottom-actions {{selectedPlanet.isEnemy || selectedPlanet.canColonize || selectedPlanet.canReturn ? 'dual' : 'single'}}">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'planet-back' ? 'focused' : ''}}" bindtap="goBack">
            <text>{{focusTargetId == 'planet-back' ? '▶ ' : ''}}返回星域</text>
          </button>
          <button ink:if="{{selectedPlanet.isEnemy}}" class="action-button bottom-btn primary {{focusTargetId == 'planet-action' ? 'focused' : ''}}" bindtap="prepareExpedition">
            <text>{{focusTargetId == 'planet-action' ? '▶ ' : ''}}配置远征</text>
          </button>
          <button ink:if="{{selectedPlanet.canColonize}}" class="action-button bottom-btn primary {{focusTargetId == 'planet-action' ? 'focused' : ''}}" bindtap="openColonize">
            <text>{{focusTargetId == 'planet-action' ? '▶ ' : ''}}殖民</text>
          </button>
          <button ink:if="{{selectedPlanet.canReturn}}" class="bottom-btn {{returnArmed ? 'action-button primary' : 'action-button quiet'}} {{focusTargetId == 'planet-action' ? 'focused' : ''}}" bindtap="returnColony">
            <text>{{focusTargetId == 'planet-action' ? '▶ ' : ''}}{{returnArmed ? '再次确认归还' : '归还殖民地'}}</text>
          </button>
        </view>
      </view>

      <!-- Colonize Confirmation Screen -->
      <view ink:if="{{screen == 'colonize'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">{{colonizeTarget.name}}</text>
          <text class="screen-kicker">殖民确认</text>
        </view>
        <view class="expedition-clean">
          <view class="expedition-top">
            <view class="expedition-metric">
              <text class="expedition-metric-key">可用舰船</text>
              <text class="expedition-metric-value">{{colonizeAvailable}}</text>
            </view>
            <view class="expedition-metric">
              <text class="expedition-metric-key">殖民需求</text>
              <text class="expedition-metric-value">{{colonizeRequired}}</text>
            </view>
            <view class="expedition-metric">
              <text class="expedition-metric-key">预计结果</text>
              <text class="expedition-metric-value">{{colonizeStatusLabel}}</text>
            </view>
          </view>
          <text class="colonize-alert {{colonizeSufficient ? '' : 'risk'}}">{{colonizeAlertText}}</text>
        </view>
        <view class="screen-bottom-actions dual">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'colonize-back' ? 'focused' : ''}}" bindtap="goBack">
            <text>{{focusTargetId == 'colonize-back' ? '▶ ' : ''}}返回</text>
          </button>
          <button class="bottom-btn {{colonizeCanStart ? 'action-button primary' : 'action-button disabled'}} {{focusTargetId == 'colonize-confirm' ? 'focused' : ''}}" bindtap="confirmColonize">
            <text>{{focusTargetId == 'colonize-confirm' ? '▶ ' : ''}}{{colonizeConfirmLabel}}</text>
          </button>
        </view>
      </view>

      <!-- Colony Mail List Screen -->
      <view ink:if="{{screen == 'mail'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">殖民邮件</text>
          <text class="screen-kicker">{{mailPending}}/3 待处理</text>
        </view>
        <view ink:if="{{mailEvents.length > 0}}" class="mail-list">
          <button ink:for="{{mailEvents}}" class="{{item.baseClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}" data-event-id="{{item.id}}" bindtap="openMailEvent">
            <text class="mail-index">{{item.focusId == focusTargetId ? '▶' : item.index}}</text>
            <view class="mail-copy">
              <text class="mail-title">{{item.title}}</text>
              <text class="mail-source">{{item.sourceLine}}</text>
            </view>
            <text class="planet-enter">{{item.focusId == focusTargetId ? '●' : '›'}}</text>
          </button>
        </view>
        <view ink:if="{{mailEvents.length == 0}}" class="empty-box">
          <text>暂无待处理邮件</text>
          <text>新邮件会自动抵达。</text>
        </view>
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'mail-back' ? 'focused' : ''}}" data-zone="bridge-left" bindtap="goBridgeZone">
            <text>{{focusTargetId == 'mail-back' ? '▶ ' : ''}}返回左舷总览</text>
          </button>
        </view>
      </view>

      <!-- Colony Mail Detail Screen -->
      <view ink:if="{{screen == 'mail-detail'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">{{activeEvent.title}}</text>
          <text class="screen-kicker">{{activeEvent.source}}</text>
        </view>
        <view class="mail-detail">
          <text class="mail-body">{{activeEvent.displayBody}}</text>
          <view class="mail-options">
            <button ink:for="{{eventOptions}}" class="{{item.baseClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}" data-option-index="{{item.index}}" bindtap="selectMailOption">
              <text>{{item.focusId == focusTargetId ? '▶ ' : ''}}{{item.ordinal}} · {{item.label}}</text>
              <text class="choice-preview">{{item.preview}}</text>
            </button>
          </view>
        </view>
        <view class="screen-bottom-actions dual">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'mail-detail-speak' ? 'focused' : ''}}" bindtap="toggleReadActiveMail">
            <text>{{focusTargetId == 'mail-detail-speak' ? '▶ ' : ''}}{{ttsSpeaking ? '停止朗读' : '朗读邮件'}}</text>
          </button>
          <button class="action-button bottom-btn quiet {{focusTargetId == 'mail-detail-back' ? 'focused' : ''}}" bindtap="goBack">
            <text>{{focusTargetId == 'mail-detail-back' ? '▶ ' : ''}}返回邮箱</text>
          </button>
        </view>
      </view>

      <!-- Faction Trade Screen -->
      <view ink:if="{{screen == 'trade'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">阵营贸易</text>
          <text class="screen-kicker trade-relations">海帕 {{relationStarCore}} · 陆巡 {{relationHeavyWall}}</text>
        </view>
        <view class="trade-list">
          <button ink:for="{{tradeOffers}}" class="{{item.baseClass}} {{item.focusId == focusTargetId ? 'focused' : ''}}" data-offer-id="{{item.id}}" bindtap="tradeOffer">
            <view class="trade-copy">
              <text class="trade-title">{{item.focusId == focusTargetId ? '▶ ' : ''}}{{item.faction}} / {{item.name}}</text>
              <text class="trade-meta">{{item.meta}}</text>
            </view>
            <text class="trade-price">{{item.price}}</text>
            <text class="trade-go">交换</text>
          </button>
        </view>
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'trade-back' ? 'focused' : ''}}" data-zone="bridge-right" bindtap="goBridgeZone">
            <text>{{focusTargetId == 'trade-back' ? '▶ ' : ''}}返回右舷舰队</text>
          </button>
        </view>
      </view>

      <!-- Expedition Configuration Screen -->
      <view ink:if="{{screen == 'expedition'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">{{expeditionTarget.name}}</text>
          <text class="screen-kicker">敌对目标 · {{expeditionTarget.tierLabel}}</text>
        </view>
        <view class="expedition-clean">
          <view class="expedition-top">
            <view class="expedition-metric">
              <text class="expedition-metric-key">可用舰船</text>
              <text class="expedition-metric-value">{{availableShips}}</text>
            </view>
            <view class="expedition-metric">
              <text class="expedition-metric-key">推荐投入</text>
              <text class="expedition-metric-value">{{expeditionTarget.recommended}}</text>
            </view>
            <view class="expedition-metric">
              <text class="expedition-metric-key">预计胜率</text>
              <text class="expedition-metric-value">{{expeditionWinChance}}%</text>
            </view>
          </view>
          <text class="expedition-alert">{{expeditionDanger}}</text>
          <text class="expedition-rule">步进 10（不足 10 艘可全额投入）；每船耗人/能/合各 1。</text>
          <view class="investment-clean">
            <button class="action-button invest-step-btn {{focusTargetId == 'expedition-minus' ? 'focused' : ''}}" data-delta="-10" bindtap="adjustInvestment">
              <text>{{focusTargetId == 'expedition-minus' ? '▶ ' : ''}}-10</text>
            </button>
            <view class="investment-value-clean">
              <text class="investment-value-number">{{investment}}</text>
              <text class="investment-value-caption">出征舰船 / 上限 {{investmentMax}}</text>
            </view>
            <button class="action-button invest-step-btn {{focusTargetId == 'expedition-plus' ? 'focused' : ''}}" data-delta="10" bindtap="adjustInvestment">
              <text>{{focusTargetId == 'expedition-plus' ? '▶ ' : ''}}+10</text>
            </button>
          </view>
        </view>
        <view class="screen-bottom-actions dual">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'expedition-back' ? 'focused' : ''}}" bindtap="goBack">
            <text>{{focusTargetId == 'expedition-back' ? '▶ ' : ''}}返回</text>
          </button>
          <button class="bottom-btn {{investment > 0 ? 'action-button primary' : 'action-button disabled'}} {{focusTargetId == 'expedition-confirm' ? 'focused' : ''}}" bindtap="confirmExpedition">
            <text>{{focusTargetId == 'expedition-confirm' ? '▶ ' : ''}}确认远征</text>
          </button>
        </view>
      </view>

      <!-- Expedition Travel Screen (with Black-Hole Warp Tunnel Canvas Animation) -->
      <view ink:if="{{screen == 'travel'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">远征舰队跃迁中</text>
          <text class="screen-kicker">剩余 {{travelData.secondsLeft}} 秒</text>
        </view>
        <view class="travel-warp-box">
          <canvas
            id="travelCanvas"
            class="travel-canvas"
            width="{{viewportWidth}}"
            height="{{travelCanvasHeight}}"
            style="width: {{viewportWidth}}px; height: {{travelCanvasHeight}}px;"
          ></canvas>
        </view>
        <view class="travel-stage">
          <view class="travel-endpoints">
            <text>{{travelData.fromLabel}}</text>
            <text class="travel-right">{{travelData.toLabel}}</text>
          </view>
          <view class="travel-track">
            <view class="travel-progress" style="width: {{travelData.progress}}%;"></view>
          </view>
          <view class="travel-caption">
            <text>黑洞虫洞航道</text>
            <text class="travel-right">{{travelData.progress}}%</text>
          </view>
        </view>
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn primary {{focusTargetId == 'travel-bridge' ? 'focused' : ''}}" data-zone="bridge-center" bindtap="goBridgeZone">
            <text>{{focusTargetId == 'travel-bridge' ? '▶ ' : ''}}返回中枢等待</text>
          </button>
        </view>
      </view>

      <!-- Battle / Colonize Cutscene (non-skippable vector CG) -->
      <view ink:if="{{screen == 'battle'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="battle-stage {{battleStageClass}}">
          <view class="battle-hud-top">
            <text class="battle-signal">{{battleSignal}}</text>
            <text class="screen-kicker">{{battleTargetName}}</text>
          </view>
          <view class="battle-cg">
            <canvas
              id="battleCanvas"
              class="battle-canvas"
              width="{{viewportWidth}}"
              height="{{battleCanvasHeight}}"
              style="width: {{viewportWidth}}px; height: {{battleCanvasHeight}}px;"
            ></canvas>
          </view>
          <view class="battle-hud-bottom">
            <text class="battle-title">{{battleTitle}}</text>
            <text class="battle-subtitle">{{battleSubtitle}}</text>
          </view>
        </view>
      </view>

      <!-- Expedition / Colonize Result Screen -->
      <view ink:if="{{screen == 'result'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">{{resultData.headerTitle}}</text>
          <text class="screen-kicker">{{resultData.wonLabel}}</text>
        </view>
        <view class="result-layout">
          <view class="result-hero">
            <text class="result-title">{{resultData.title}}</text>
            <text class="result-copy">{{resultData.text}}</text>
            <text class="screen-meta">{{resultData.objective}}</text>
          </view>
          <view class="result-stats">
            <view class="open-panel">
              <view class="panel-line">
                <text class="panel-line-label">目标</text>
                <text class="panel-line-value">{{resultData.targetName}}</text>
              </view>
              <view class="panel-line">
                <text class="panel-line-label">投入</text>
                <text class="panel-line-value">{{resultData.investment}} / {{resultData.recommended}}</text>
              </view>
              <view class="panel-line">
                <text class="panel-line-label">损耗</text>
                <text class="panel-line-value">{{resultData.lostShips}} 舰</text>
              </view>
              <view class="panel-line">
                <text class="panel-line-label">新产出</text>
                <text class="panel-line-value">{{resultData.outputText}}</text>
              </view>
            </view>
          </view>
        </view>
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn primary {{focusTargetId == 'result-finish' ? 'focused' : ''}}" bindtap="finishResult">
            <text>{{focusTargetId == 'result-finish' ? '▶ ' : ''}}{{resultData.kind == 'colonize' ? '返回行星详情' : '返回舰桥'}}</text>
          </button>
        </view>
      </view>
    </scroll-view>

    <view ink:if="{{showControlBar}}" class="control-bar {{reticleLocked ? 'locked' : ''}} {{toastVisible ? 'toast-mode' : ''}}">
      <text ink:if="{{toastVisible}}" class="control-toast-text">[提示] {{toastText}}</text>
      <text ink:if="{{toastVisible == false}}" class="control-prefix">{{controlPrefix}}</text>
      <text ink:if="{{toastVisible == false}}" class="control-position">{{focusPosition}}</text>
      <text ink:if="{{toastVisible == false}}" class="control-focus">{{focusTargetLabel}}</text>
      <text ink:if="{{toastVisible == false}}" class="control-help">{{controlHelp}}</text>
    </view>

    <view ink:if="{{toastVisible && !showControlBar}}" class="toast">{{toastText}}</view>

    <!-- Full-screen transparent Gaze Reticle Canvas Overlay (active only in Gaze Mode) -->
    <canvas
      id="gazeCanvas"
      class="gaze-canvas {{showGazeCanvas ? '' : 'gaze-canvas-hidden'}}"
      width="{{canvasWidth}}"
      height="{{canvasHeight}}"
      style="width: {{canvasWidth}}px; height: {{canvasHeight}}px;"
    ></canvas>
  </view>
</page>

<style>
@import "/styles/app.css";
</style>
