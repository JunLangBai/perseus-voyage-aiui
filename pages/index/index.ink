<script def>
{
  "navigationBarTitleText": "英仙座远航",
  "description": "Rokid AIUI 立体星轨全息舰桥控制台（V型双轴翼台 + 中央八角星盘全息仪 + 顶舱翼片，注视展开固定）与视线/镜腿双模策略应用。",
  "target": "_blank",
  "schema": {
    "data": {
      "type": "object",
      "properties": {}
    }
  }
}
</script>

<script setup>
import wx from 'wx';
import * as SpeechApi from 'speech';
import * as Game from '../../game/engine.js';
import {
  formatBattleResultTts,
  formatExpeditionDepartureTts,
  PLANETS,
  TUTORIAL_SLIDES,
  VOICE_COMMAND_PAGES,
} from '../../game/content.js';
import {
  clearPendingTap,
  createTempleInputState,
  DOUBLE_TAP_WINDOW_MS,
  findDefaultFocusIndex,
  findFocusIndex,
  isTempleTouchSignal,
  moveFocusIndex,
  TEMP_TEMPLE_TIMEOUT_MS,
  TEMP_TEMPLE_WAKE_TAP_SUPPRESS_MS,
  templeGesture,
  templeIntent,
} from '../../interaction/temple.js';
import {
  BRIDGE_HUB_SCREEN,
  isBridgeHub,
  isBridgeZone,
  normalizeBridgeZone,
} from '../../interaction/bridge-spatial.js';
import {
  BridgeConsoleController,
  getSlotByZone,
} from '../../interaction/bridge-console.js';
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
import { TUTORIAL_TTS_RATE, VoiceTtsController } from '../../interaction/voice-tts.js';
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

const NATIVE_TAP_SUPPRESS_MS = 600;
const KEY_AFTER_NATIVE_TAP_SUPPRESS_MS = 400;
const ACTION_DEBOUNCE_MS = 240;
const TEMP_TEMPLE_ENTER_TOAST = '已短暂切换为镜腿模式，30秒无操作后恢复视觉专注';
const TEMP_TEMPLE_RESTORE_TOAST = '30秒无操作，已恢复视觉专注模式';

const SCREEN_LIST_KEYS = Object.freeze({
  opening: ['openingPlanets'],
  'voice-commands': ['voiceCommandPage'],
  mail: ['mailEvents'],
  'mail-detail': ['eventOptions'],
  trade: ['tradeOffers'],
  starfield: ['starfieldInnerNodes', 'starfieldOuterNodes'],
});

function readHostViewport() {
  const rawW = Number(globalThis.innerWidth);
  const rawH = Number(globalThis.innerHeight);
  if (!(rawW >= 120 && rawH >= 100)) return null;
  return normalizeViewport(rawW, rawH);
}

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
    shellViewportStyle: ' width: 100vw; height: 100vh;',
    hostTarget: '_blank',
    isBridgeHub: false,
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
    controlMode: 'temple',
    isGazeControl: false,
    isTempleControl: true,
    tempTempleActive: false,
    gazeStarting: false,
    gazeActive: false,
    gazeFallback: false,
    gazeSensorKind: '',
    gazeFocusId: '',
    gazeFocusLabel: '',
    gazeMode: false,
    gazeControlEnabled: false,
    spatialEnabled: false,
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
    menuControlLabel: '操控模式：镜腿操控',
    menuSpatialLabel: '操控模式：镜腿操控',
    menuGazeLabel: '操控模式：镜腿操控',
    menuTtsLabel: '语音播报：仅关键',
    menuRestartLabel: '开始新远征',
    ttsMode: 'critical',
    ttsModeLabel: '仅关键',
    voiceListening: false,
    ttsSpeaking: false,
    tickerText: '深空中继在线',
    resourceItems: [],
    resPopulation: '0',
    resEnergy: '0',
    resAlloy: '0',
    resShips: '0',
    resShipsWarning: false,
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
    controlPrefix: '镜腿',
    controlHelp: '上下滑选焦 · 单击确认 · 双击返回',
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
    tutorialIndex: 0,
    tutorialTotal: TUTORIAL_SLIDES.length,
    tutorialSlide: TUTORIAL_SLIDES[0],
    tutorialIsLast: false,
    tutorialIsControlSlide: false,
    tutorialFromMenu: false,
    tutorialNextLabel: `下一张 (1/${TUTORIAL_SLIDES.length})`,
    tutorialTempleLabel: '● 镜腿操控 [当前]',
    tutorialGazeLabel: '○ 视线控制',
    tutorialStageHeight: 260,
    voiceCommandPageIndex: 0,
    voiceCommandPageCount: VOICE_COMMAND_PAGES.length,
    voiceCommandPage: VOICE_COMMAND_PAGES[0],
  },

  onLoad() {
    // Do NOT call enableWorldAwareness() unconditionally here:
    // GazeAimController activates it only as Tier-2 sensor fallback when gaze mode is chosen,
    // preventing conflicts with AbsoluteOrientationSensor and keeping temple mode 100% sensor-free.
    const viewport = readHostViewport() || { ...DEFAULT_VIEWPORT };
    this._viewport = viewport;
    this._hostTarget = '_blank';
    this._viewportSyncTimers = [];
    this._onWindowResize = null;
    if (typeof globalThis.addEventListener === 'function') {
      this._onWindowResize = () => {
        this.syncViewportMetrics();
      };
      try {
        globalThis.addEventListener('resize', this._onWindowResize);
      } catch {
        this._onWindowResize = null;
      }
    }
    this._focusContextKey = '';
    this._focusIndex = -1;
    this._focusTargetId = '';
    this._pendingTapTargetId = '';
    this._pendingTapScreen = '';
    this._lastTempleKeyAt = 0;
    this._lastTempleTapKeyAt = 0;
    this._lastNativeTapAt = 0;
    this._lastActionExecutedAt = 0;
    this._templeInputState = createTempleInputState();
    this._singleTapTimer = null;
    this._singleTapToken = 0;
    this._tempTempleTimer = null;
    this._tempTempleToken = 0;
    this._tempTempleWakeAt = 0;
    this._tempTempleWakeViaRawTouch = false;
    this._pendingRestoreGazeAfterBattle = false;
    this._suppressGazeIdleCallback = false;
    this._clockTimer = null;
    this._autosaveTimer = null;
    this._gazeFallbackNotified = false;
    this._selectedResult = null;
    this._ambientTickerText = '深空中继在线';
    this._renderedTickerAmbient = '';
    this._cachedGazeTargets = null;
    this._gazeTargetsDirty = true;
    this._pendingCollapseZone = '';
    this._liveConsoleMeta = null;
    this._cutscene = new CutscenePlayer({ frameMs: 48 });
    this._gaze = this.createGazeController();
    this._bridgeConsole = this.createBridgeConsoleController();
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
      this._resumeScreen = BRIDGE_HUB_SCREEN;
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
      if (!this._game.started && !this._game.tutorialCompleted) {
        this.openTutorial({ fromMenu: false });
      } else {
        this.renderAll(Date.now(), { screen: 'menu', transitionClass: 'slide-in-right' });
      }
      this.syncControlModeRuntime();
    }, 650);
  },

  clearViewportSyncTimers() {
    if (Array.isArray(this._viewportSyncTimers) && this._viewportSyncTimers.length > 0) {
      for (let i = 0; i < this._viewportSyncTimers.length; i += 1) {
        clearTimeout(this._viewportSyncTimers[i]);
      }
      this._viewportSyncTimers = [];
    }
  },

  scheduleViewportSync() {
    this.clearViewportSyncTimers();
    if (!Array.isArray(this._viewportSyncTimers)) {
      this._viewportSyncTimers = [];
    }
    const delays = [60, 220, 500];
    for (let i = 0; i < delays.length; i += 1) {
      const timerId = setTimeout(() => {
        if (Array.isArray(this._viewportSyncTimers)) {
          this._viewportSyncTimers = this._viewportSyncTimers.filter((id) => id !== timerId);
        }
        this.syncViewportMetrics();
      }, delays[i]);
      this._viewportSyncTimers.push(timerId);
    }
  },

  syncViewportMetrics(options = {}) {
    const force = Boolean(options && options.force);
    const next = readHostViewport();
    if (!next) return false;
    const unchanged = Boolean(
      this._viewport
      && this._viewport.width === next.width
      && this._viewport.height === next.height
      && this.data.canvasWidth === next.width
      && this.data.canvasHeight === next.height,
    );
    if (unchanged && !force) {
      return false;
    }
    this._viewport = next;
    this.renderAll(Date.now(), {
      canvasWidth: next.width,
      canvasHeight: next.height,
    });
    if (this._gaze) {
      const gazeSizeChanged = this._gaze.width !== next.width || this._gaze.height !== next.height;
      this._gaze.setViewport(next.width, next.height);
      if (force && !gazeSizeChanged && this._gaze.active && !this._gaze.fallback) {
        this._gaze.context = null;
        this._gaze.lastDrawn = null;
        this._gaze.wake();
      }
    }
    if (this.data.screen === BRIDGE_HUB_SCREEN && this._bridgeConsole?.active) {
      const nextConsoleW = Number(this.data.viewportWidth) || 456;
      const nextConsoleH = Number(this.data.viewportHeight) || 316;
      const consoleSizeChanged = this._bridgeConsole.width !== nextConsoleW
        || this._bridgeConsole.height !== nextConsoleH;
      this._bridgeConsole.setViewport(nextConsoleW, nextConsoleH);
      if (force && !consoleSizeChanged) {
        this._bridgeConsole.context = null;
        this._bridgeConsole.lastRenderKey = '';
        this._bridgeConsole.markDirty();
      }
    }
    if ((this.data.screen === 'travel' || this.data.screen === 'battle') && this._cutscene?.active) {
      this.syncCutsceneRuntime();
    }
    return true;
  },

  onReady() {
    this.syncViewportMetrics();
    this.scheduleViewportSync();
  },

  onTargetChanged(target, _previousTarget) {
    const nextTarget = target === '_current' || target === '_inline' ? '_current' : '_blank';
    this._hostTarget = nextTarget;
    if (this.data.hostTarget !== nextTarget) {
      this.setData({ hostTarget: nextTarget });
    }
    this.syncViewportMetrics({ force: true });
    this.scheduleViewportSync();
  },

  onShow() {
    this.syncViewportMetrics();
    this.scheduleViewportSync();
    this.startClock();
    this.refreshFromClock();
    if (this.data.screen !== 'boot') {
      this.syncControlModeRuntime();
      this.syncBridgeConsoleRuntime();
      this.syncCutsceneRuntime();
    }
  },

  onHide() {
    this.clearViewportSyncTimers();
    this.clearTempTempleTimer();
    this._tempTempleWakeAt = 0;
    this._tempTempleWakeViaRawTouch = false;
    this._pendingRestoreGazeAfterBattle = false;
    this.stopBridgeConsole();
    this.stopCutscene();
    this._suppressGazeIdleCallback = true;
    try {
      this.stopGazeMode();
    } finally {
      this._suppressGazeIdleCallback = false;
    }
    if (this.data.tempTempleActive || this.data.gazeActive || this.data.gazeStarting) {
      this.setData({
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFocusId: '',
        gazeFocusLabel: '',
        tempTempleActive: false,
      });
    }
    this.stopVoiceResources();
    this.stopClock();
    this.cancelPendingTempleTap();
    if (this._game) this.persist();
  },

  onUnload() {
    this.clearViewportSyncTimers();
    if (this._onWindowResize && typeof globalThis.removeEventListener === 'function') {
      try {
        globalThis.removeEventListener('resize', this._onWindowResize);
      } catch {
        // Ignore teardown errors.
      }
      this._onWindowResize = null;
    }
    this.clearTempTempleTimer();
    this._tempTempleWakeAt = 0;
    this._tempTempleWakeViaRawTouch = false;
    this._pendingRestoreGazeAfterBattle = false;
    this.stopBridgeConsole();
    this.stopCutscene();
    this._suppressGazeIdleCallback = true;
    try {
      this.stopGazeMode();
    } finally {
      this._suppressGazeIdleCallback = false;
    }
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
      speechModule: SpeechApi,
      onStateChange: (listening) => {
        this.setData({ voiceListening: listening });
        if (this.data.screen === BRIDGE_HUB_SCREEN && this._bridgeConsole?.active) {
          this._bridgeConsole.markDirty();
        }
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

  createBridgeConsoleController() {
    return new BridgeConsoleController({
      width: Number(this.data.viewportWidth) || 456,
      height: Number(this.data.viewportHeight) || 316,
      createCanvas: () => (typeof wx !== 'undefined' && typeof wx.createCanvasContext === 'function'
        ? wx.createCanvasContext('bridgeConsoleCanvas')
        : null),
      getViewModel: () => (this._liveConsoleMeta ? { ...this.data, ...this._liveConsoleMeta } : this.data),
      onFocusChange: (targetId, slot) => this.handleConsoleFocusChange(targetId, slot),
      onConfirm: (targetId, slot) => this.handleConsoleConfirm(targetId, slot),
    });
  },

  ensureBridgeConsole() {
    if (!this._bridgeConsole) {
      this._bridgeConsole = this.createBridgeConsoleController();
    }
    return this._bridgeConsole;
  },

  stopBridgeConsole(options = {}) {
    if (this._bridgeConsole) {
      this._bridgeConsole.stop(options);
    }
  },

  syncBridgeConsoleRuntime() {
    if (this.data.screen !== BRIDGE_HUB_SCREEN) {
      this.stopBridgeConsole();
      return;
    }
    const consoleCtrl = this.ensureBridgeConsole();
    const width = Number(this.data.viewportWidth) || 456;
    const height = Number(this.data.viewportHeight) || 316;
    const isGaze = this.isGazeControlActive();
    const collapseFromZone = this._pendingCollapseZone || '';
    this._pendingCollapseZone = '';

    consoleCtrl.setViewport(width, height);
    consoleCtrl.start({
      isGazeMode: isGaze,
      initialYaw: isGaze && this._gaze ? this._gaze.yaw : 0,
      initialPitch: isGaze && this._gaze ? this._gaze.pitch : 0,
      initialFocusId: this._focusTargetId || 'bridge-hub-center',
      collapseFromZone,
    });
  },

  handleConsoleFocusChange(targetId, slot) {
    if (!this.isGazeControlActive() || this.data.screen !== BRIDGE_HUB_SCREEN) return;
    const nextId = targetId || '';
    const label = slot
      ? (slot.kind === 'panel' ? `展开 ${slot.ordinal} ${slot.title}` : slot.title)
      : '';
    const patch = {
      gazeFocusId: nextId,
      gazeFocusLabel: label,
      focusTargetId: nextId,
      focusTargetLabel: label || '转头瞄准星盘、翼台或顶舱入口',
      focusPosition: nextId ? '锁定' : '环视',
      reticleLocked: Boolean(nextId),
    };
    const delta = diffStatePatch(this.data, patch);
    if (delta) {
      this.setData(delta);
    }
  },

  handleConsoleConfirm(targetId, slot) {
    if (!this.isGazeControlActive() || this.data.screen !== BRIDGE_HUB_SCREEN || !targetId) return false;
    if (slot && slot.kind === 'panel' && slot.zone) {
      this.goBridgeZone(this.datasetEvent({ zone: slot.zone }));
      return true;
    }
    return this.activateTargetById(targetId, { fromGaze: true });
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
      isExternalCanvas: () => this.data.screen === BRIDGE_HUB_SCREEN,
      onPoseUpdate: (yaw, pitch) => {
        if (this.data.screen === BRIDGE_HUB_SCREEN && this._bridgeConsole?.active) {
          this._bridgeConsole.setGazeAngles(yaw, pitch);
        }
      },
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
    return resolveControlMode(this._game) === 'gaze'
      && !this.data.gazeFallback
      && !this.data.tempTempleActive;
  },

  canEnterTempTempleMode() {
    if (this.data.screen === 'boot' || this.data.screen === 'battle') return false;
    return resolveControlMode(this._game) === 'gaze'
      && !this.data.gazeFallback
      && !this.data.tempTempleActive;
  },

  clearTempTempleTimer() {
    if (this._tempTempleTimer) {
      clearTimeout(this._tempTempleTimer);
      this._tempTempleTimer = null;
    }
    this._tempTempleToken = (this._tempTempleToken || 0) + 1;
  },

  scheduleTempTempleRestore(timeoutMs = TEMP_TEMPLE_TIMEOUT_MS) {
    if (!this.data.tempTempleActive) return;
    if (resolveControlMode(this._game) !== 'gaze' || this.data.gazeFallback) {
      this.clearTempTempleTimer();
      return;
    }
    this.clearTempTempleTimer();
    const token = this._tempTempleToken;
    const waitMs = Math.max(0, Number(timeoutMs) || TEMP_TEMPLE_TIMEOUT_MS);
    this._tempTempleTimer = setTimeout(() => {
      if (token !== this._tempTempleToken) return;
      this._tempTempleTimer = null;
      this.exitTempTempleMode({ reason: 'timeout' });
    }, waitMs);
  },

  touchTempTempleActivity() {
    if (!this.data.tempTempleActive) return;
    this._pendingRestoreGazeAfterBattle = false;
    this.scheduleTempTempleRestore();
  },

  enterTempTempleMode({ fromRawTouch = false, now = Date.now() } = {}) {
    if (!this.canEnterTempTempleMode()) return false;
    const seededFocusId = this.data.gazeFocusId || '';
    this.cancelPendingTempleTap();
    this._pendingRestoreGazeAfterBattle = false;
    this._tempTempleWakeAt = now;
    this._tempTempleWakeViaRawTouch = Boolean(fromRawTouch);

    this._suppressGazeIdleCallback = true;
    try {
      this.stopGazeMode();
    } finally {
      this._suppressGazeIdleCallback = false;
    }

    if (seededFocusId) {
      const targets = this.getFocusTargets();
      if (findFocusIndex(targets, seededFocusId) >= 0) {
        this._focusTargetId = seededFocusId;
      }
    }

    this.renderAll(now, {
      ...neutralSpatialPatch(),
      gazeStarting: false,
      gazeFallback: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
      tempTempleActive: true,
    });
    this.syncBridgeConsoleRuntime();
    this.scheduleTempTempleRestore();
    this.showToast(TEMP_TEMPLE_ENTER_TOAST, 3000);
    return true;
  },

  exitTempTempleMode({ reason = 'timeout', silent = false } = {}) {
    this.clearTempTempleTimer();
    this._tempTempleWakeAt = 0;
    this._tempTempleWakeViaRawTouch = false;
    if (!this.data.tempTempleActive) return false;

    if (reason === 'timeout' && (this.data.screen === 'boot' || this.data.screen === 'battle')) {
      this._pendingRestoreGazeAfterBattle = true;
      return false;
    }

    this._pendingRestoreGazeAfterBattle = false;
    this.cancelPendingTempleTap();
    this.setData({ tempTempleActive: false });

    if (reason === 'timeout' && resolveControlMode(this._game) === 'gaze' && !this.data.gazeFallback) {
      const started = this.syncControlModeRuntime();
      this.renderAll();
      this.syncBridgeConsoleRuntime();
      if (!silent) {
        if (started) {
          this.showToast(TEMP_TEMPLE_RESTORE_TOAST, 3000);
        } else {
          this.showToast('传感器暂不可用，继续保持镜腿操控', 2600);
        }
      }
      return started;
    }
    return true;
  },

  handleGazeModeChange(mode, sensorKind = '') {
    if (this._suppressGazeIdleCallback && mode === 'idle') return;
    if (this.data.tempTempleActive && mode !== 'idle') return;
    if (mode === 'starting') {
      this.renderAll(Date.now(), {
        gazeStarting: true,
        gazeActive: false,
        gazeFallback: false,
        gazeSensorKind: sensorKind,
        gazeMode: false,
        spatialActive: false,
      });
      return;
    }
    if (mode === 'active') {
      this._gazeFallbackNotified = false;
      this.renderAll(Date.now(), {
        gazeStarting: false,
        gazeActive: true,
        gazeFallback: false,
        gazeSensorKind: sensorKind,
        gazeMode: true,
        spatialActive: true,
      });
      return;
    }
    if (mode === 'fallback') {
      this.renderAll(Date.now(), {
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFallback: true,
        gazeFocusId: '',
        gazeFocusLabel: '',
      });
      this.syncBridgeConsoleRuntime();
      return;
    }
    this.renderAll(Date.now(), {
      ...neutralSpatialPatch(),
      gazeStarting: false,
      gazeFallback: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.syncBridgeConsoleRuntime();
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
    if (mode === 'temple' || this.data.tempTempleActive) {
      this._suppressGazeIdleCallback = true;
      try {
        controller.stop();
      } finally {
        this._suppressGazeIdleCallback = false;
      }
      this.renderAll(Date.now(), {
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFallback: false,
        gazeFocusId: '',
        gazeFocusLabel: '',
      });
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

  notifyGazeTransition(nextScreen = this.data.screen, prevScreen = this.data.screen) {
    this.invalidateGazeTargets();
    if (this._gaze && this._gaze.active) {
      const fromHub = prevScreen === BRIDGE_HUB_SCREEN;
      const toHub = nextScreen === BRIDGE_HUB_SCREEN;
      this._gaze.beginTransitionDelay(this._gaze.transitionDelayMs, {
        snapCursor: fromHub,
      });
      if (toHub) {
        this._gaze.clearCanvas();
      } else if (fromHub && nextScreen !== 'boot' && nextScreen !== 'battle') {
        this._gaze.wake();
      }
    }
  },

  recenterSpatial() {
    if (this._gaze && this._gaze.active) {
      this._gaze.recenter();
      if (this.data.screen === BRIDGE_HUB_SCREEN && this._bridgeConsole?.active) {
        this._bridgeConsole.setGazeAngles(0, 0);
        this._bridgeConsole.requireMove();
      }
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
    if (this.isGazeControlActive() && this.data.gazeActive) return;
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

  isVoiceFocusTarget() {
    if (this._focusTargetId === 'bridge-voice-listen') return true;
    if (this._focusTargetId === 'bridge-hub-secondary' && !this._game?.fleet?.expedition) {
      return true;
    }
    return false;
  },

  abortActiveVoiceListen() {
    if (this._voiceListen && (this._voiceListen.listening || this._voiceListen.isBusy?.())) {
      this._voiceListen.abort();
    }
  },

  applyTempleIntent(intent, options = {}) {
    if (this.data.screen === 'boot' || this.data.screen === 'battle') return;
    const now = Number(options.now) || Date.now();
    const justEnteredTempTemple = Boolean(options.justEnteredTempTemple);
    const isBack = intent.type === 'back' || (intent.type === 'tap' && intent.sequence === 'double');
    // Defensive guard if applyTempleIntent is ever called directly while active gaze is still on.
    if (this.isGazeControlActive() && this.data.gazeActive) {
      if (isBack) {
        this.cancelPendingTempleTap();
        this.abortActiveVoiceListen();
        this.goBack({ __fromFocusAction: true, fromTempleBack: true });
        return;
      }
      if (!this.enterTempTempleMode({ fromRawTouch: false, now })) {
        return;
      }
    }
    if (intent.type === 'previous') {
      this._tempTempleWakeViaRawTouch = false;
      this.cancelPendingTempleTap();
      this.moveFocus(-1);
      return;
    }
    if (intent.type === 'next') {
      this._tempTempleWakeViaRawTouch = false;
      this.cancelPendingTempleTap();
      this.moveFocus(1);
      return;
    }
    if (isBack) {
      this._tempTempleWakeViaRawTouch = false;
      this.cancelPendingTempleTap();
      this.abortActiveVoiceListen();
      this.goBack({
        __fromFocusAction: true,
        fromTempleBack: true,
        suppressMenuToast: justEnteredTempTemple,
      });
      return;
    }
    if (intent.type === 'tap' && intent.sequence === 'single') {
      // First touch waking temporary temple mode only reveals temple focus & prompts the user
      // instead of blindly activating an unseen button (a rapid 2nd tap still works as double-tap back).
      if (justEnteredTempTemple) {
        return;
      }
      if (
        this._tempTempleWakeViaRawTouch
        && this._tempTempleWakeAt
        && now - this._tempTempleWakeAt <= TEMP_TEMPLE_WAKE_TAP_SUPPRESS_MS
      ) {
        this._tempTempleWakeViaRawTouch = false;
        return;
      }
      this._tempTempleWakeViaRawTouch = false;
      // Invoke microphone / speech recognition synchronously inside the key event when focused on the
      // voice trigger so runtime interaction gates accept start(); a second tap within the window aborts & goes back.
      if (this.isVoiceFocusTarget()) {
        const lastNativeAt = Number(this._lastNativeTapAt) || 0;
        if (lastNativeAt && now - lastNativeAt <= KEY_AFTER_NATIVE_TAP_SUPPRESS_MS) {
          return;
        }
        this._lastActionExecutedAt = now;
        this.triggerVoiceListen({ __fromFocusAction: true, fromInteractive: true });
        return;
      }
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
    // In active gaze control mode, a native temple tap safely enters temporary temple mode
    // (revealing focus & prompting user) without blindly activating the tapped button on first touch.
    if (this.isGazeControlActive() && this.data.gazeActive) {
      this.enterTempTempleMode({ fromRawTouch: false, now });
      return true;
    }
    if (this._singleTapTimer) return true;
    const lastTapKeyAt = Number(this._lastTempleTapKeyAt) || 0;
    if (lastTapKeyAt && now - lastTapKeyAt <= NATIVE_TAP_SUPPRESS_MS) return true;
    const lastExecAt = Number(this._lastActionExecutedAt) || 0;
    if (lastExecAt && now - lastExecAt <= ACTION_DEBOUNCE_MS) return true;
    this.cancelPendingTempleTap();
    this._lastNativeTapAt = now;
    this._lastActionExecutedAt = now;
    if (this.data.tempTempleActive) {
      this.touchTempTempleActivity();
    }
    return false;
  },

  focusContextKey(screen = this.data.screen, state = this.data) {
    if (screen === 'planet') return `planet:${state.selectedPlanetId || ''}`;
    if (screen === 'mail-detail') return `mail-detail:${state.activeEventId || ''}`;
    if (screen === 'starfield') return `starfield:${normalizeSectorIndex(state.starfieldSector)}`;
    if (screen === 'tutorial') {
      const idx = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Math.floor(Number(state.tutorialIndex) || 0)));
      const slide = TUTORIAL_SLIDES[idx] || TUTORIAL_SLIDES[0];
      return `tutorial:${slide?.id === 'controls' ? 'controls' : 'slide'}`;
    }
    return screen || 'boot';
  },

  getFocusActions() {
    return {
      continueFromMenu: () => this.continueFromMenu(),
      toggleControlMode: () => this.toggleControlMode(),
      selectControlMode: ({ mode } = {}) => this.selectControlMode(this.datasetEvent({ mode })),
      cycleTtsMode: () => this.cycleTtsMode(),
      goVoiceCommands: () => this.goVoiceCommands(),
      toggleColonyUpkeep: () => this.toggleColonyUpkeep(),
      openTutorial: ({ fromMenu } = {}) => this.openTutorial({ fromMenu: Boolean(fromMenu) }),
      skipTutorial: () => this.skipTutorial(),
      nextTutorialSlide: () => this.nextTutorialSlide(),
      stepVoiceCommandPage: ({ delta }) => this.stepVoiceCommandPage(this.datasetEvent({ delta })),
      requestReset: () => this.requestReset(),
      requestExit: () => this.requestExit(),
      startColony: ({ planetId }) => this.startColony(this.datasetEvent({ planetId })),
      expandBridgeZone: ({ zone }) => this.expandBridgeZone(this.datasetEvent({ zone })),
      goBridgeConsole: ({ fromZone }) => this.goBridgeConsole(this.datasetEvent({ fromZone })),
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

  getFocusTargets(state = this.data) {
    return buildFocusTargets(
      state.screen,
      this._game,
      state,
      this.getFocusActions(),
    );
  },

  resolveFocus(screen = this.data.screen, state = this.data) {
    const targets = this.getFocusTargets(state);
    const contextKey = this.focusContextKey(screen, state);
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
    if (this.isGazeControlActive() && this.data.gazeActive) return;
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
    if (this.data.screen === BRIDGE_HUB_SCREEN && this._bridgeConsole?.active) {
      this._bridgeConsole.setTempleFocus(nextTarget.id);
    }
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
    if (screen === BRIDGE_HUB_SCREEN) {
      if (this._bridgeConsole?.transition) {
        return;
      }
      if (!shouldPersist) {
        const claimWindow = Game.getClaimWindow(this._game, now);
        const autoHarvestStatus = claimWindow.ready
          ? '可结算产出等待自动入库'
          : `${Math.max(1, Math.ceil(claimWindow.nextClaimMs / 1000))} 秒后自动收获`;
        const travelData = this._game.fleet?.expedition
          ? buildTravelData(this._game, this._game.fleet.expedition, now)
          : null;
        this._liveConsoleMeta = {
          claimReady: claimWindow.ready,
          autoHarvestStatus,
          travelData,
          hasActiveExpedition: Boolean(this._game.fleet?.expedition),
        };
        if (this._bridgeConsole?.active) {
          this._bridgeConsole.markDirty();
        }
        return;
      }
    }
    const needsTickRender = shouldPersist
      || screen === 'travel'
      || screen === BRIDGE_HUB_SCREEN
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

  showToast(text, durationMs = 2400) {
    this.clearToastTimer();
    this.setData({ toastText: text, toastVisible: true });
    const delay = Math.max(800, Number(durationMs) || 2400);
    this._toastTimer = setTimeout(() => {
      this.setData({ toastVisible: false });
      this._toastTimer = null;
    }, delay);
  },

  setScreen(screen, direction = 'forward', extraPatch = null) {
    const prevScreen = this.data.screen;
    if (screen !== 'mail-detail' && screen !== 'tutorial') {
      this.stopMailNarration();
    }
    if (screen !== 'travel' && screen !== 'battle') {
      this.stopCutscene();
    }
    if (screen !== BRIDGE_HUB_SCREEN) {
      this.stopBridgeConsole({ skipClear: true });
    }
    if ((isBridgeHub(screen) || isBridgeZone(screen)) && this.autoHarvest(Date.now()).ok) {
      this.persist();
    }
    if (isBridgeHub(screen) || isBridgeZone(screen)) {
      this._resumeScreen = screen;
    }
    this.notifyGazeTransition(screen, prevScreen);
    this.renderAll(Date.now(), {
      ...(extraPatch || {}),
      screen,
      activeNav: screen,
      transitionClass: direction === 'expand'
        ? 'panel-expand-in'
        : direction === 'back'
          ? 'slide-in-left'
          : 'slide-in-right',
      returnArmed: false,
      resetArmed: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.syncBridgeConsoleRuntime();
    this.syncCutsceneRuntime();
  },

  continueFromMenu(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    let screen = this._resumeScreen || (this._game.started ? BRIDGE_HUB_SCREEN : 'opening');
    if (screen === 'travel' && !this._game?.fleet?.expedition) {
      screen = BRIDGE_HUB_SCREEN;
    }
    if (screen === 'result' && !this._selectedResult && !this._game?.lastBattleResult) {
      screen = BRIDGE_HUB_SCREEN;
    }
    if (isBridgeHub(screen)) {
      this.goBridgeConsole();
      return;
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
    if (isBridgeHub(this.data.screen) || isBridgeZone(this.data.screen)) {
      this._resumeScreen = this.data.screen;
    }
    this.setScreen('menu', 'back');
  },

  speakTutorialSlide(index = this.data.tutorialIndex) {
    const clamped = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Math.floor(Number(index) || 0)));
    const slide = TUTORIAL_SLIDES[clamped];
    if (!slide || !slide.ttsText) return;
    this.stopMailNarration();
    if (this._game?.settings?.ttsMode === 'off') return;
    this.ensureTts().speakInterruptible(slide.ttsText, {
      voice: slide.voice,
      rate: TUTORIAL_TTS_RATE,
      manual: true,
    });
  },

  openTutorial(event) {
    const isProgrammatic = Boolean(event && typeof event === 'object' && 'fromMenu' in event);
    if (!isProgrammatic && this.shouldIgnoreNativeTap(event)) return;
    const fromMenu = isProgrammatic
      ? Boolean(event.fromMenu)
      : eventDataset(event).fromMenu === 'true' || this.data.screen === 'menu';
    this._focusTargetId = 'tutorial-next';
    this._focusContextKey = '';
    this.setScreen('tutorial', 'forward', {
      tutorialIndex: 0,
      tutorialFromMenu: fromMenu,
    });
    this.speakTutorialSlide(0);
  },

  nextTutorialSlide(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const current = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(this.data.tutorialIndex) || 0));
    if (current >= TUTORIAL_SLIDES.length - 1) {
      this.finishTutorial({ skipped: false });
      return;
    }
    const nextIdx = current + 1;
    this.renderAll(Date.now(), {
      tutorialIndex: nextIdx,
      transitionClass: 'slide-in-right',
    });
    this.speakTutorialSlide(nextIdx);
  },

  prevTutorialSlide() {
    const current = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(this.data.tutorialIndex) || 0));
    if (current <= 0) return;
    const prevIdx = current - 1;
    this.renderAll(Date.now(), {
      tutorialIndex: prevIdx,
      transitionClass: 'slide-in-left',
    });
    this.speakTutorialSlide(prevIdx);
  },

  skipTutorial(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    this.finishTutorial({ skipped: true });
  },

  finishTutorial({ skipped = false } = {}) {
    this.stopMailNarration();
    const fromMenu = Boolean(this.data.tutorialFromMenu);
    if (this._game && !this._game.tutorialCompleted) {
      this._game = Game.setTutorialCompleted(this._game, true);
      this.persist();
    }
    if (fromMenu) {
      this.setScreen('menu', 'back', { tutorialFromMenu: false });
      if (skipped) this.showToast('已跳过新手教程。');
      return;
    }
    if (!this._game?.started) {
      this.setScreen('opening', 'forward', { tutorialFromMenu: false });
      this.showToast(skipped ? '已跳过教程，请选择第一颗殖民地。' : '教程完成，请选择第一颗殖民地。');
      return;
    }
    this.goBridgeConsole();
  },

  goVoiceCommands(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    this._focusTargetId = 'voice-help-next';
    this._focusContextKey = '';
    this.setScreen('voice-commands', 'forward', {
      voiceCommandPageIndex: 0,
    });
  },

  stepVoiceCommandPage(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const rawDelta = typeof event === 'number'
      ? event
      : Number(eventDataset(event).delta || 0);
    const delta = rawDelta < 0 ? -1 : 1;
    const total = VOICE_COMMAND_PAGES.length;
    const current = Number(this.data.voiceCommandPageIndex) || 0;
    const nextPage = ((current + delta) % total + total) % total;
    this.renderAll(Date.now(), {
      voiceCommandPageIndex: nextPage,
      transitionClass: delta < 0 ? 'slide-in-left' : 'slide-in-right',
    });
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

  applyControlMode(rawMode, { fromTutorial = false } = {}) {
    this.cancelPendingTempleTap();
    this.clearTempTempleTimer();
    this._tempTempleWakeAt = 0;
    this._tempTempleWakeViaRawTouch = false;
    this._pendingRestoreGazeAfterBattle = false;
    if (this.data.tempTempleActive) {
      this.setData({ tempTempleActive: false });
    }
    const targetMode = rawMode === 'gaze' || rawMode === 'spatial' ? 'gaze' : 'temple';
    const prevMode = resolveControlMode(this._game);
    const onControlSlide = fromTutorial
      || (this.data.screen === 'tutorial' && Boolean(this.data.tutorialIsControlSlide));
    this._game = Game.setControlMode(this._game, targetMode);
    this.persist();

    if (targetMode === 'temple') {
      this._suppressGazeIdleCallback = true;
      try {
        this.stopGazeMode();
      } finally {
        this._suppressGazeIdleCallback = false;
      }
      if (onControlSlide) {
        this._focusTargetId = 'tutorial-next';
      }
      this.renderAll(Date.now(), {
        ...neutralSpatialPatch(),
        gazeStarting: false,
        gazeFallback: false,
        gazeFocusId: '',
        gazeFocusLabel: '',
        tempTempleActive: false,
      });
      this.syncBridgeConsoleRuntime();
      this.showToast(onControlSlide
        ? '已选定镜腿操控（语音指令随时可用），可继续下一张。'
        : '已切换为镜腿操控：全程由镜腿上下滑与单击操作。');
      return true;
    }

    const started = prevMode === 'gaze' && this._gaze?.active && !this._gaze?.fallback
      ? true
      : this.syncControlModeRuntime();
    if (!started && onControlSlide) {
      this._focusTargetId = 'tutorial-next';
    }
    this.renderAll();
    this.syncBridgeConsoleRuntime();
    if (started) {
      this.showToast(onControlSlide
        ? (prevMode === 'gaze'
          ? '当前已为视线控制（语音指令随时可用），注视「下一张」继续。'
          : '已选定视线控制（语音指令随时可用），转头瞄准「下一张」继续。')
        : '已切换为视线控制：转头瞄准目标停留一圈即可确认。');
    } else {
      this.showToast('当前设备无可用传感器，暂由镜腿操控接管。');
    }
    return started;
  },

  selectControlMode(event) {
    const isString = typeof event === 'string';
    if (!isString && this.shouldIgnoreNativeTap(event)) return false;
    const rawMode = isString ? event : eventDataset(event).mode;
    return this.applyControlMode(rawMode, {
      fromTutorial: this.data.screen === 'tutorial',
    });
  },

  toggleControlMode(event) {
    if (this.shouldIgnoreNativeTap(event)) return false;
    const currentMode = resolveControlMode(this._game);
    const nextMode = currentMode === 'gaze' ? 'temple' : 'gaze';
    return this.applyControlMode(nextMode);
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
    const fromWakeup = Boolean(event?.fromWakeup);
    const fromInteractive = Boolean(event?.fromInteractive);
    if (!fromWakeup && !fromInteractive && this.shouldIgnoreNativeTap(event)) return false;
    if (this._game?.settings?.voiceListenEnabled === false) {
      this.showToast('语音监听已关闭，可使用当前操控模式或唤醒词。');
      return false;
    }
    const listener = this.ensureVoiceListen();
    if (listener.listening) {
      if (fromWakeup) {
        this.showToast('正在聆听，请说出指令...');
        return true;
      }
      listener.stop({ reason: 'manual' });
      this.showToast('已停止语音聆听。');
      return false;
    }
    this.stopMailNarration();
    const started = listener.start();
    if (started) {
      this.showToast('请说出指令（最长 6 秒）...');
      return true;
    }
    return false;
  },

  renderAll(now = Date.now(), extraPatch = null) {
    if (!this._game) return;
    this._liveConsoleMeta = null;
    this.invalidateGazeTargets();
    const baseState = extraPatch ? { ...this.data, ...extraPatch } : this.data;
    const screen = baseState.screen;
    const focus = this.resolveFocus(screen, baseState);
    const patch = buildPageViewModel(
      this._game,
      {
        ...baseState,
        selectedResult: this._selectedResult,
      },
      focus,
      now,
    );
    if (screen === 'starfield' && !patch.focusedPlanetId && patch.starfieldTargetCard) {
      this._defaultStarfieldCard = patch.starfieldTargetCard;
    }
    if (this._renderedTickerAmbient !== this._ambientTickerText) {
      patch.tickerText = this._ambientTickerText;
      this._renderedTickerAmbient = this._ambientTickerText;
    }
    if (screen === 'expedition' && baseState.expeditionTarget) {
      const inv = buildInvestmentView(
        this._game,
        baseState.expeditionTarget.id,
        baseState.investment,
      );
      if (inv) Object.assign(patch, inv);
    }
    const prevScreen = this.data.screen;
    const merged = extraPatch ? { ...extraPatch, ...patch } : patch;
    const delta = diffStatePatch(this.data, merged) || {};
    let hasDelta = Object.keys(delta).length > 0;
    if (screen !== prevScreen) {
      const listKeys = SCREEN_LIST_KEYS[screen];
      if (Array.isArray(listKeys)) {
        for (let i = 0; i < listKeys.length; i += 1) {
          const key = listKeys[i];
          if (merged[key] !== undefined) {
            delta[key] = merged[key];
            hasDelta = true;
          }
        }
      }
    }
    if (hasDelta) {
      this.setData(delta);
    }
    if (this.data.screen === BRIDGE_HUB_SCREEN && this._bridgeConsole?.active) {
      this._bridgeConsole.markDirty();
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

  goBridgeConsole(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game || !this._game.started) {
      this.setScreen('opening', 'forward');
      return;
    }
    const rawFrom = typeof event === 'string'
      ? event
      : (eventDataset(event).fromZone || (isBridgeZone(this.data.screen) ? this.data.screen : ''));
    const fromZone = isBridgeZone(rawFrom) ? rawFrom : '';
    this._pendingCollapseZone = fromZone;
    this._focusContextKey = '';
    const slot = fromZone ? getSlotByZone(fromZone) : null;
    this._focusTargetId = slot ? slot.id : 'bridge-hub-center';
    this.setScreen(BRIDGE_HUB_SCREEN, 'back');
  },

  expandBridgeZone(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const rawZone = typeof event === 'string' ? event : eventDataset(event).zone;
    const zone = normalizeBridgeZone(rawZone, 'bridge-center');
    const slot = getSlotByZone(zone);
    if (
      this.data.screen === BRIDGE_HUB_SCREEN
      && slot
      && this._bridgeConsole?.active
      && this._bridgeConsole?.context
    ) {
      this._bridgeConsole.triggerExpand(slot.id, () => {
        this.goBridgeZone(this.datasetEvent({ zone }));
      });
      return;
    }
    this.goBridgeZone(this.datasetEvent({ zone }));
  },

  goBridgeZone(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const rawZone = typeof event === 'string' ? event : eventDataset(event).zone;
    if (rawZone === 'menu') {
      this.goMenu();
      return;
    }
    if (rawZone === BRIDGE_HUB_SCREEN) {
      this.goBridgeConsole();
      return;
    }
    let extraPatch = null;
    if (this.data.screen === 'result') {
      if (this._game?.lastBattleResult) {
        this._game = Game.acknowledgeBattleResult(this._game);
        this.persist();
      }
      this._selectedResult = null;
      extraPatch = { resultData: null };
    }
    if (!this._game || !this._game.started) {
      this.setScreen('opening', 'forward', extraPatch);
      return;
    }
    const zone = normalizeBridgeZone(rawZone, 'bridge-center');
    const fromHub = this.data.screen === BRIDGE_HUB_SCREEN;
    this._focusTargetId = '';
    this._focusContextKey = '';
    this.setScreen(zone, fromHub ? 'expand' : 'back', extraPatch);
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
    const prevScreen = this.data.screen;
    this.notifyGazeTransition('starfield', prevScreen);
    this._focusTargetId = '';
    this._focusContextKey = '';
    this.renderAll(Date.now(), {
      starfieldSector: sector,
      focusedPlanetId: '',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
  },

  goStarfield(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game.started) {
      this.showToast('先选择第一颗殖民地。');
      return;
    }
    const prevScreen = this.data.screen;
    const requestedId = typeof event === 'string'
      ? event
      : (eventDataset(event).planetId || '');
    const anchorPlanet = PLANET_BY_ID[requestedId]
      || (prevScreen === 'planet' ? PLANET_BY_ID[this.data.selectedPlanetId] : null)
      || nextRecommendedPlanet(this._game, PLANETS)
      || PLANETS[0];
    const sector = planetSectorIndex(anchorPlanet.id);
    this.stopBridgeConsole({ skipClear: true });
    this._focusContextKey = '';
    this._focusTargetId = `star-planet-${anchorPlanet.id}`;
    this.notifyGazeTransition('starfield', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'starfield',
      activeNav: 'starfield',
      transitionClass: prevScreen === 'planet' ? 'slide-in-left' : 'slide-in-right',
      starfieldSector: sector,
      focusedPlanetId: anchorPlanet.id,
      returnArmed: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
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
    const prevScreen = this.data.screen;
    this.stopBridgeConsole({ skipClear: true });
    this.notifyGazeTransition('mail', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'mail',
      activeNav: 'mail',
      activeEventId: '',
      transitionClass: 'slide-in-right',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
  },

  goTravel(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game?.fleet?.expedition) return;
    const prevScreen = this.data.screen;
    const now = Date.now();
    this.stopBridgeConsole({ skipClear: true });
    this.notifyGazeTransition('travel', prevScreen);
    this.renderAll(now, {
      screen: 'travel',
      activeNav: 'travel',
      transitionClass: 'slide-in-right',
      travelData: buildTravelData(this._game, this._game.fleet.expedition, now),
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.syncCutsceneRuntime();
  },

  goTrade(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    if (!this._game.started) return;
    const prevScreen = this.data.screen;
    this.stopBridgeConsole({ skipClear: true });
    this.notifyGazeTransition('trade', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'trade',
      activeNav: 'trade',
      transitionClass: 'slide-in-right',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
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
    this._resumeScreen = BRIDGE_HUB_SCREEN;
    this._pendingCollapseZone = '';
    this._focusTargetId = 'bridge-hub-center';
    this._focusContextKey = '';
    this.setScreen(BRIDGE_HUB_SCREEN, 'forward');
    this.showToast(result.message);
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
    const prevScreen = this.data.screen;
    this.stopBridgeConsole({ skipClear: true });
    this.notifyGazeTransition('planet', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'planet',
      selectedPlanetId: planetId,
      activeNav: 'planet',
      transitionClass: 'slide-in-right',
      returnArmed: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
  },

  openColonize(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const planet = PLANET_BY_ID[this.data.selectedPlanetId];
    if (!planet || planet.originOwner !== 'unowned') {
      this.showToast('该行星不需要殖民。');
      return;
    }
    const prevScreen = this.data.screen;
    this.notifyGazeTransition('colonize', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'colonize',
      colonizeTarget: { id: planet.id, name: planet.name },
      activeNav: 'colonize',
      transitionClass: 'slide-in-right',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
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
    this.showColonizeCutscene({ colonizeTarget: null, selectedPlanetId: targetId });
  },

  showColonizeCutscene(extraPatch = null) {
    if (!this._selectedResult) return;
    const prevScreen = this.data.screen;
    this.stopBridgeConsole({ skipClear: true });
    this.stopMailNarration();
    this.clearBattleTimer();
    this.notifyGazeTransition('battle', prevScreen);
    const result = this._selectedResult;
    this.renderAll(Date.now(), {
      ...(extraPatch || {}),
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
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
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
    const prevScreen = this.data.screen;
    const max = Game.getMaxInvestment(this._game);
    const preferred = Math.min(planet.recommended, max);
    this.stopBridgeConsole({ skipClear: true });
    this.notifyGazeTransition('expedition', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'expedition',
      selectedPlanetId: planetId,
      expeditionTarget: { id: planet.id, name: planet.name },
      investment: preferred,
      activeNav: 'expedition',
      transitionClass: 'slide-in-right',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
  },

  adjustInvestment(event) {
    if (this.shouldIgnoreNativeTap(event)) return false;
    const delta = Number(eventDataset(event).delta || 0);
    const max = Game.getMaxInvestment(this._game);
    const next = Game.adjustExpeditionInvestment(this.data.investment, delta, max);
    if (next === this.data.investment) {
      this.showToast(delta < 0 ? '已达到最低投入。' : '已达到可用舰船上限。');
      return false;
    }
    this.setData({ investment: next });
    this.renderAll();
    return true;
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
    const prevScreen = this.data.screen;
    const now = Date.now();
    this._game = result.state;
    this.persist();
    const targetName = this.data.expeditionTarget.name;
    this.notifyGazeTransition('travel', prevScreen);
    this._resumeScreen = 'travel';
    this.renderAll(now, {
      screen: 'travel',
      activeNav: 'travel',
      transitionClass: 'slide-in-right',
      travelData: buildTravelData(this._game, result.expedition, now),
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.syncCutsceneRuntime();
    this.showToast(result.message);
    this.ensureTts().speakImmediate(
      0,
      formatExpeditionDepartureTts(targetName, result.expedition.durationSeconds),
    );
  },

  showBattle() {
    if (!this._selectedResult) return;
    const prevScreen = this.data.screen;
    this.stopBridgeConsole({ skipClear: true });
    this.stopMailNarration();
    this.clearBattleTimer();
    this.notifyGazeTransition('battle', prevScreen);
    const result = this._selectedResult;
    this.renderAll(Date.now(), {
      screen: 'battle',
      transitionClass: 'slide-in-right',
      battleKind: 'battle',
      battleStageClass: result.cgType,
      battleSignal: 'FLEET CONTACT · 轨道交火中',
      battleTargetName: result.targetName,
      battleTitle: result.title,
      battleSubtitle: `${result.targetName} · 投入 ${result.investment} / 战损 ${result.lostShips}`,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.syncCutsceneRuntime();
    this._battleTimer = setTimeout(() => {
      this.openResult();
    }, 4200);
  },

  openResult() {
    const prevScreen = this.data.screen;
    this.clearBattleTimer();
    this.stopCutscene();
    this.notifyGazeTransition('result', prevScreen);
    this._resumeScreen = 'bridge-center';
    this.renderAll(Date.now(), {
      screen: 'result',
      transitionClass: 'slide-in-right',
      resultData: this._selectedResult
        ? resultModel(this._selectedResult, this._game)
        : this.data.resultData,
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    if (this._selectedResult) {
      this.ensureTts().speakImmediate(
        0,
        formatBattleResultTts(this._selectedResult, Boolean(this._game?.completedAt)),
      );
    }
    if (this._pendingRestoreGazeAfterBattle && this.data.tempTempleActive) {
      this.exitTempTempleMode({ reason: 'timeout' });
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
    if (finished && finished.kind === 'colonize' && finished.targetId && PLANET_BY_ID[finished.targetId]) {
      this.setScreen('planet', 'back', { resultData: null, selectedPlanetId: finished.targetId });
      return;
    }
    this._focusTargetId = '';
    this._focusContextKey = '';
    this.setScreen('bridge-center', 'back', { resultData: null });
  },

  openMailEvent(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const eventId = eventDataset(event).eventId;
    const mail = this._game.pendingEvents.find((item) => item.id === eventId);
    if (!mail) return;
    const prevScreen = this.data.screen;
    this.stopMailNarration();
    this.notifyGazeTransition('mail-detail', prevScreen);
    this._focusTargetId = 'mail-option-0';
    this._focusContextKey = '';
    this.renderAll(Date.now(), {
      screen: 'mail-detail',
      activeEventId: eventId,
      activeEvent: mail,
      selectedOptionIndex: -1,
      activeNav: 'mail',
      transitionClass: 'slide-in-right',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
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
    const prevScreen = this.data.screen;
    this.stopMailNarration();
    const result = Game.chooseEvent(this._game, activeEvent.id, index, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this._game = result.state;
    this.persist();
    this.notifyGazeTransition('mail', prevScreen);
    this.renderAll(Date.now(), {
      screen: 'mail',
      activeEventId: '',
      activeEvent: null,
      selectedOptionIndex: -1,
      transitionClass: 'slide-in-left',
      gazeFocusId: '',
      gazeFocusLabel: '',
    });
    this.showToast(result.message);
    if (options.fromVoiceCommand) {
      this.ensureTts().speakImmediate(2, `已执行${chosenOption.label}。`, { fromVoiceCommand: true });
    }
  },

  tradeOffer(event) {
    if (this.shouldIgnoreNativeTap(event)) return false;
    const offerId = eventDataset(event).offerId;
    const result = Game.tradeResources(this._game, offerId);
    if (!result.ok) {
      this.showToast(result.message);
      return false;
    }
    this._game = result.state;
    this.persist();
    this.renderAll();
    this.showToast(result.message);
    return true;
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
    const prevScreen = this.data.screen;
    this.clearTempTempleTimer();
    this._tempTempleWakeAt = 0;
    this._tempTempleWakeViaRawTouch = false;
    this._pendingRestoreGazeAfterBattle = false;
    Game.resetSavedState(localStorage);
    this.stopBridgeConsole({ skipClear: true });
    this.stopCutscene();
    this.clearBattleTimer();
    this._game = Game.setTutorialCompleted(Game.createDefaultState(Date.now()), true);
    this._selectedResult = null;
    this.notifyGazeTransition('opening', prevScreen);
    this._resumeScreen = 'opening';
    this.renderAll(Date.now(), {
      screen: 'opening',
      selectedPlanetId: '',
      expeditionTarget: null,
      activeEventId: '',
      resetArmed: false,
      travelData: null,
      resultData: null,
      transitionClass: 'slide-in-right',
      gazeFocusId: '',
      gazeFocusLabel: '',
      tempTempleActive: false,
    });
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
    if (typeof wx !== 'undefined' && typeof wx.exitMiniProgram === 'function') {
      wx.exitMiniProgram();
      return;
    }
    this.renderAll();
    this.showToast('当前环境不支持退出游戏。');
  },

  goBack(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    const screen = this.data.screen;
    if (screen === 'boot' || screen === 'battle') return;
    if (screen === 'menu') {
      if (event && event.fromTempleBack && !event.suppressMenuToast) {
        this.showToast('已在主菜单，如需退出请选择「退出游戏」。');
      }
      return;
    }
    this.stopMailNarration();
    if (screen === 'tutorial') {
      const current = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(this.data.tutorialIndex) || 0));
      if (current > 0) {
        this.prevTutorialSlide();
      } else if (this.data.tutorialFromMenu) {
        this.finishTutorial({ skipped: true });
      } else {
        this.skipTutorial();
      }
      return;
    }
    if (screen === 'voice-commands') {
      this.setScreen('menu', 'back');
      return;
    }
    if (screen === 'mail-detail') {
      this.notifyGazeTransition('mail', screen);
      this.renderAll(Date.now(), {
        screen: 'mail',
        activeEventId: '',
        selectedOptionIndex: -1,
        transitionClass: 'slide-in-left',
        gazeFocusId: '',
        gazeFocusLabel: '',
      });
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
    if (isBridgeZone(screen)) {
      this.goBridgeConsole(screen);
      return;
    }
    if (isBridgeHub(screen) || screen === 'opening') {
      if (isBridgeHub(screen)) this._resumeScreen = screen;
      this.setScreen('menu', 'back');
      return;
    }
    this.goBridgeConsole();
  },

  onHeadGesture() {
    // Head gestures are intentionally disabled; interaction follows active mode strictly.
  },

  handleBridgeConsoleTap(event) {
    if (this.shouldIgnoreNativeTap(event)) return;
    // shouldIgnoreNativeTap already checked and recorded ACTION_DEBOUNCE_MS;
    // run the focused target directly so activateFocusedTarget does not self-debounce.
    const focus = this.resolveFocus();
    if (!focus.target) return;
    focus.target.run();
  },

  handleTempleKey(event, phase) {
    if (!event) return;
    const now = Date.now();
    if (!this._templeInputState) {
      this._templeInputState = createTempleInputState();
    }
    const isTouch = isTempleTouchSignal(event);
    const gesture = templeGesture(event);
    // Per AIUI events.md: host default actions (app exit on Backspace, root scroll / focus
    // navigation on ArrowUp/ArrowDown, host activation on Enter) run after onKeyUp.
    // Never call preventDefault() in onKeyDown (which can disrupt host key-up or bindtap
    // delivery); call preventDefault() strictly in onKeyUp for handled glasses gestures.
    if (gesture) {
      if (phase === 'up' && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      this._lastTempleKeyAt = now;
      if (gesture === 'tap' || gesture === 'back') {
        this._lastTempleTapKeyAt = now;
      }
    } else if (phase === 'down') {
      const code = String(event.code || event.key || '');
      if (code && !/globalhook/i.test(code)) {
        console?.debug?.('[PerseusVoyage][Temple] unhandled key:', code, event.keyCode ?? '');
      }
    }

    let justEnteredTempTemple = false;
    if (isTouch) {
      if (this.canEnterTempTempleMode()) {
        justEnteredTempTemple = this.enterTempTempleMode({
          fromRawTouch: !gesture,
          now,
        });
      } else if (this.data.tempTempleActive) {
        this.touchTempTempleActivity();
      }
    }

    if (!gesture) return;
    const intent = templeIntent(event, phase, this._templeInputState, now);
    if (!intent || intent.type === 'consume') return;
    this.applyTempleIntent(intent, { justEnteredTempTemple, now });
  },

  onKeyDown(event) {
    this.handleTempleKey(event, 'down');
  },

  onKeyUp(event) {
    this.handleTempleKey(event, 'up');
  },

  executeVoiceText(text) {
    const handled = this.runVoiceCommand(text);
    if (handled && this.data.tempTempleActive) {
      this.touchTempTempleActivity();
    }
    return handled;
  },

  runVoiceCommand(text) {
    const command = parseVoiceCommand(text, {
      screen: this.data.screen,
      activeEvent: this.data.activeEvent,
    });
    if (!command || command.type === 'blocked-battle') {
      return false;
    }
    const fromVoiceCommand = true;

    if (command.type === 'tutorial-skip') {
      if (this.data.screen === 'tutorial') {
        this.skipTutorial();
        return true;
      }
      return false;
    }
    if (command.type === 'page-next') {
      if (this.data.screen === 'tutorial') {
        this.nextTutorialSlide();
        return true;
      }
      if (this.data.screen === 'voice-commands') {
        this.stepVoiceCommandPage(1);
        return true;
      }
      return false;
    }
    if (command.type === 'page-prev') {
      if (this.data.screen === 'tutorial') {
        this.prevTutorialSlide();
        return true;
      }
      if (this.data.screen === 'voice-commands') {
        this.stepVoiceCommandPage(-1);
        return true;
      }
      return false;
    }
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
    if (command.type === 'nav-console') {
      this.goBridgeConsole();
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
    if (command.type === 'nav-voice-commands') {
      this.stopMailNarration();
      this.goVoiceCommands();
      return true;
    }
    if (command.type === 'nav-tutorial') {
      this.openTutorial({ fromMenu: this.data.screen === 'menu' || Boolean(this._game?.started) });
      return true;
    }
    if (command.type === 'nav-menu') {
      this.stopMailNarration();
      this.goMenu();
      return true;
    }
    if (command.type === 'set-control-mode') {
      this.applyControlMode(command.mode, {
        fromTutorial: this.data.screen === 'tutorial',
      });
      return true;
    }
    if (command.type === 'toggle-control-mode') {
      this.toggleControlMode();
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
    const screen = this.data.screen;
    const parts = [event?.text, event?.keyword];
    if (event?.detail) parts.push(event.detail.text, event.detail.keyword);
    const text = parts.filter(Boolean).join(' ').trim();

    // Protect non-skippable boot & battle cutscenes
    if (screen === 'boot' || screen === 'battle') {
      return;
    }

    // Direct command payload (one-shot wakeup+ASR or simulator/test injection)
    if (text) {
      const parsed = parseVoiceCommand(text, {
        screen,
        activeEvent: this.data.activeEvent,
      });
      if (parsed && parsed.type !== 'blocked-battle') {
        const handled = this.executeVoiceText(text);
        if (handled) {
          event?.preventDefault?.();
          return;
        }
      }
    }

    // Standard Rokid AIUI wakeup ("乐奇", "Hi Rokid", "clickAiAssist", etc.):
    // event.keyword carries only the wake word, NOT the spoken command —
    // intercept host default assistant and synchronously start listening for the game command.
    if (this._game?.settings?.voiceListenEnabled === false) {
      return;
    }
    const listener = this.ensureVoiceListen();
    const canListen = typeof listener.isSupported === 'function'
      ? listener.isSupported()
      : true;
    if (!canListen) {
      return;
    }

    console?.info?.('[PerseusVoyage][Voice] onVoiceWakeup -> start listening:', text || '(wakeup)');
    event?.preventDefault?.();
    this.triggerVoiceListen({ fromWakeup: true, __fromFocusAction: true });
  },
};
</script>

<page>
  <view
    class="app-shell app-viewport-fill {{isGazeControl ? 'mode-gaze' : 'mode-temple'}}"
    style="width: 480px; height: 352px;{{shellViewportStyle}}"
  >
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
      <view class="resource-cell">
        <image class="iso-icon iso-icon-sm" src="/assets/icons/iso-population.png" mode="aspectFit"></image>
        <text class="resource-key">人口</text>
        <text class="resource-value">{{resPopulation}}</text>
      </view>
      <view class="resource-cell">
        <image class="iso-icon iso-icon-sm" src="/assets/icons/iso-energy.png" mode="aspectFit"></image>
        <text class="resource-key">能源</text>
        <text class="resource-value">{{resEnergy}}</text>
      </view>
      <view class="resource-cell">
        <image class="iso-icon iso-icon-sm" src="/assets/icons/iso-alloy.png" mode="aspectFit"></image>
        <text class="resource-key">合金</text>
        <text class="resource-value">{{resAlloy}}</text>
      </view>
      <view class="resource-cell">
        <image class="iso-icon iso-icon-sm" src="/assets/icons/iso-ships.png" mode="aspectFit"></image>
        <text class="resource-key">舰船</text>
        <text class="resource-value {{resShipsWarning ? 'warning' : ''}}">{{resShips}}</text>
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
          <text class="menu-eyebrow">本地远征存档 · {{isGazeControl ? '视线控制模式' : (tempTempleActive ? '临时镜腿模式' : '镜腿操控模式')}}</text>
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
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-voice-commands' ? 'focused' : ''}}" bindtap="goVoiceCommands">
            <text>{{focusTargetId == 'menu-voice-commands' ? '▶ ' : ''}}语音指令列表</text>
          </button>
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-colony-upkeep' ? 'focused' : ''}}" bindtap="toggleColonyUpkeep">
            <text>{{focusTargetId == 'menu-colony-upkeep' ? '▶ ' : ''}}{{menuUpkeepLabel}}</text>
          </button>
          <button class="action-button menu-btn quiet {{focusTargetId == 'menu-tutorial' ? 'focused' : ''}}" data-from-menu="true" bindtap="openTutorial">
            <text>{{focusTargetId == 'menu-tutorial' ? '▶ ' : ''}}新手教程</text>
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

      <!-- Opening Tutorial Screen (Single Pre-Rendered Monochrome-Green PNG + Synced Voice Narration) -->
      <view ink:if="{{screen == 'tutorial'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="tutorial-stage" style="height: {{tutorialStageHeight}}px;">
          <image class="tutorial-slide-img" src="{{tutorialSlide.image}}" mode="aspectFit"></image>
        </view>
        <view ink:if="{{tutorialIsControlSlide}}" class="tutorial-mode-row">
          <button
            class="action-button tutorial-mode-btn {{controlMode == 'temple' ? 'primary selected' : 'quiet'}} {{focusTargetId == 'tutorial-mode-temple' ? 'focused' : ''}}"
            data-mode="temple"
            bindtap="selectControlMode"
          >
            <text>{{focusTargetId == 'tutorial-mode-temple' ? '▶ ' : ''}}{{tutorialTempleLabel}}</text>
          </button>
          <button
            class="action-button tutorial-mode-btn {{controlMode == 'gaze' ? 'primary selected' : 'quiet'}} {{focusTargetId == 'tutorial-mode-gaze' ? 'focused' : ''}}"
            data-mode="gaze"
            bindtap="selectControlMode"
          >
            <text>{{focusTargetId == 'tutorial-mode-gaze' ? '▶ ' : ''}}{{tutorialGazeLabel}}</text>
          </button>
        </view>
        <view class="screen-bottom-actions dual">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'tutorial-skip' ? 'focused' : ''}}" bindtap="skipTutorial">
            <text>{{focusTargetId == 'tutorial-skip' ? '▶ ' : ''}}全部跳过</text>
          </button>
          <button class="action-button bottom-btn primary {{focusTargetId == 'tutorial-next' ? 'focused' : ''}}" bindtap="nextTutorialSlide">
            <text>{{focusTargetId == 'tutorial-next' ? '▶ ' : ''}}{{tutorialNextLabel}}</text>
          </button>
        </view>
      </view>

      <!-- Voice Commands Reference Screen (3-Page Paginated Open List) -->
      <view ink:if="{{screen == 'voice-commands'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">语音指令 · {{voiceCommandPage.title}}</text>
          <text class="screen-kicker">{{voiceCommandPage.kicker}}</text>
        </view>
        <view class="voice-help-list">
          <view ink:for="{{voiceCommandPage.items}}" class="voice-help-row">
            <text class="voice-help-cmd">{{item.cmd}}</text>
            <text class="voice-help-desc">{{item.desc}}</text>
          </view>
        </view>
        <view class="screen-bottom-actions triple">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'voice-help-prev' ? 'focused' : ''}}" data-delta="-1" bindtap="stepVoiceCommandPage">
            <text>{{focusTargetId == 'voice-help-prev' ? '▶ ' : ''}}◄ 上一页</text>
          </button>
          <button class="action-button bottom-btn quiet {{focusTargetId == 'voice-help-back' ? 'focused' : ''}}" bindtap="goMenu">
            <text>{{focusTargetId == 'voice-help-back' ? '▶ ' : ''}}返回菜单</text>
          </button>
          <button class="action-button bottom-btn primary {{focusTargetId == 'voice-help-next' ? 'focused' : ''}}" data-delta="1" bindtap="stepVoiceCommandPage">
            <text>{{focusTargetId == 'voice-help-next' ? '▶ ' : ''}}下一页 ►</text>
          </button>
        </view>
      </view>

      <view ink:if="{{screen == 'opening'}}" class="screen screen-fill {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">建立第一座殖民地</text>
          <text class="screen-kicker">选择初始据点</text>
        </view>
        <text class="screen-copy opening-copy-bar">{{isGazeControl ? '瞄准初始行星停留一圈确认并进入全息控制台。' : '镜腿上下滑选择初始行星，单击确认进入全息控制台。'}}</text>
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

      <!-- Pseudo-3D Spatial Bridge Console: 3 Side-by-Side Floating Panels (Turn Head to Browse, Gaze to Expand & Lock) -->
      <view ink:if="{{isBridgeHub}}" class="bridge-console-screen" style="height: {{viewportHeight}}px;">
        <canvas
          id="bridgeConsoleCanvas"
          class="bridge-console-canvas"
          width="{{viewportWidth}}"
          height="{{viewportHeight}}"
          style="width: {{viewportWidth}}px; height: {{viewportHeight}}px;"
          bindtap="handleBridgeConsoleTap"
        ></canvas>
      </view>

      <!-- Expanded Fixed Panel 01: Bridge Left (Colony Overview & Mail) -->
      <view ink:if="{{screen == 'bridge-left'}}" class="screen screen-fill bridge-fixed-screen {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">左舷 · 殖民总览</text>
          <text class="screen-kicker">{{totalOwned}}/10 行星 · 已固定</text>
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
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'bridge-back-console' ? 'focused' : ''}}" data-from-zone="bridge-left" bindtap="goBridgeConsole">
            <text>{{focusTargetId == 'bridge-back-console' ? '▶ ' : ''}}◄ 返回控制台</text>
          </button>
        </view>
      </view>

      <!-- Expanded Fixed Panel 02: Bridge Center (Starfield Command Hub) -->
      <view ink:if="{{screen == 'bridge-center'}}" class="screen screen-fill bridge-fixed-screen {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">中枢 · 星域指挥</text>
          <text class="screen-kicker">{{totalOwned}}/10 行星 · 已固定</text>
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
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'bridge-back-console' ? 'focused' : ''}}" data-from-zone="bridge-center" bindtap="goBridgeConsole">
            <text>{{focusTargetId == 'bridge-back-console' ? '▶ ' : ''}}◄ 返回控制台</text>
          </button>
        </view>
      </view>

      <!-- Expanded Fixed Panel 03: Bridge Right (Fleet & Trade) -->
      <view ink:if="{{screen == 'bridge-right'}}" class="screen screen-fill bridge-fixed-screen {{transitionClass}}" style="height: {{viewportHeight}}px;">
        <view class="screen-head">
          <text class="screen-title">右舷 · 舰队贸易</text>
          <text class="screen-kicker">科研 {{researchValue}} · {{researchCostLabel}} · 已固定</text>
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
        <view class="screen-bottom-actions single">
          <button class="action-button bottom-btn quiet {{focusTargetId == 'bridge-back-console' ? 'focused' : ''}}" data-from-zone="bridge-right" bindtap="goBridgeConsole">
            <text>{{focusTargetId == 'bridge-back-console' ? '▶ ' : ''}}◄ 返回控制台</text>
          </button>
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
            ink:if="{{starfieldSector == 0}}"
            class="starfield-bg-img slide-in-left"
            src="/assets/hud/starfield-disc-inner.png"
            mode="scaleToFill"
            style="width: {{starfieldStageWidth}}px; height: {{starfieldStageHeight}}px;"
          ></image>
          <image
            ink:if="{{starfieldSector == 1}}"
            class="starfield-bg-img slide-in-right"
            src="/assets/hud/starfield-disc-outer.png"
            mode="scaleToFill"
            style="width: {{starfieldStageWidth}}px; height: {{starfieldStageHeight}}px;"
          ></image>
          <text class="starfield-sector-code">{{starfieldSector == 1 ? 'SEC-02 · DEEP RIM // HEX GRAVITY WELL' : 'SEC-01 · COLONY BELT // ORBITAL DISC'}}</text>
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
