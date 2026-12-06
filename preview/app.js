// Rokid Glasses Dual-Mode Hardware Preview
// Uses the exact same GazeAimController, ui/gaze-layout.js, ui/focus-targets.js, and ui/view-model.js
// as the AIUI .ink Page. Preserves bridge & starfield track DOM nodes so horizontal slide transitions animate smoothly.

import * as Game from '../game/engine.js';
import {
  formatBattleResultTts,
  formatExpeditionDepartureTts,
  PLANETS,
  TUTORIAL_SLIDES,
  VOICE_COMMAND_PAGES,
} from '../game/content.js';
import { TUTORIAL_TTS_RATE, VoiceTtsController } from '../interaction/voice-tts.js';
import { parseVoiceCommand, VoiceListenController } from '../interaction/voice-commands.js';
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
} from '../interaction/temple.js';
import {
  BRIDGE_CONFIG,
  BRIDGE_HUB_SCREEN,
  degToRad,
  isBridgeHub,
  isBridgeZone,
  normalizeBridgeZone,
} from '../interaction/bridge-spatial.js';
import {
  BridgeConsoleController,
  getSlotByZone,
} from '../interaction/bridge-console.js';
import {
  nextRecommendedPlanet,
  normalizeSectorIndex,
  planetSectorIndex,
} from '../interaction/starfield.js';
import { GazeAimController } from '../interaction/spatial-controller.js';
import { CutscenePlayer } from '../interaction/cutscene-renderer.js';
import { buildGazeTargets, normalizeViewport } from '../ui/gaze-layout.js';
import {
  buildInvestmentView,
  buildPageViewModel,
  buildTravelData,
  PLANET_BY_ID,
  resolveControlMode,
  TTS_MODE_LABELS,
} from '../ui/view-model.js';
import { buildFocusTargets } from '../ui/focus-targets.js';

const TEMP_TEMPLE_ENTER_TOAST = '已短暂切换为镜腿模式，30秒无操作后恢复视觉专注';
const TEMP_TEMPLE_RESTORE_TOAST = '30秒无操作，已恢复视觉专注模式';

const elements = {
  wrap: document.querySelector('.preview-wrap'),
  app: document.querySelector('#app'),
  telemetry: document.querySelector('#telemetry'),
  bridgeStrip: document.querySelector('#bridge-strip'),
  resources: document.querySelector('#resources'),
  viewport: document.querySelector('#viewport'),
  control: document.querySelector('#control'),
  toast: document.querySelector('#toast'),
  canvas: document.querySelector('#gazeCanvas'),
  sim: document.querySelector('#glasses-sim'),
  sensorBadge: document.querySelector('#sensor-badge'),
  simModeBtn: document.querySelector('#sim-mode-btn'),
  simFallbackBtn: document.querySelector('#sim-fallback-btn'),
  simYaw: document.querySelector('#sim-yaw'),
  simPitch: document.querySelector('#sim-pitch'),
  simYawVal: document.querySelector('#sim-yaw-val'),
  simPitchVal: document.querySelector('#sim-pitch-val'),
  simVoiceInput: document.querySelector('#sim-voice-input'),
  simTtsBtn: document.querySelector('#sim-tts-btn'),
};

class NamespacedStorage {
  constructor(baseStorage, prefix) {
    this.baseStorage = baseStorage;
    this.prefix = prefix;
  }

  getItem(key) {
    return this.baseStorage.getItem(`${this.prefix}${key}`);
  }

  setItem(key, value) {
    this.baseStorage.setItem(`${this.prefix}${key}`, value);
  }

  removeItem(key) {
    this.baseStorage.removeItem(`${this.prefix}${key}`);
  }
}

function clearDemoStorageFromUrl() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('reset') !== '1') return;
  const keys = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key === Game.SAVE_KEY || key.startsWith('perseus-voyage.preview-fresh.')) {
      keys.push(key);
    }
  }
  keys.forEach((key) => localStorage.removeItem(key));
  params.delete('reset');
  const nextQuery = params.toString();
  const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
  window.history.replaceState({}, '', nextUrl);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

class GlassesPreview {
  constructor() {
    clearDemoStorageFromUrl();
    const params = new URLSearchParams(window.location.search);
    if (params.get('portrait') === '1' && elements.wrap) {
      elements.wrap.classList.add('portrait');
      const sizeSpan = elements.wrap.querySelector('.preview-label span:first-child');
      if (sizeSpan) sizeSpan.textContent = 'ROKID AIUI / 360 × 480 立体星轨全息舰桥';
    }
    this.viewport = normalizeViewport(
      elements.app?.clientWidth || (params.get('portrait') === '1' ? 360 : 480),
      elements.app?.clientHeight || (params.get('portrait') === '1' ? 480 : 352),
    );
    this.storage = params.has('fresh')
      ? new NamespacedStorage(localStorage, 'perseus-voyage.preview-fresh.v30.')
      : localStorage;

    this.game = Game.loadState(this.storage, Date.now());
    if (params.get('mode') === 'temple' || params.get('flat') === '1') {
      this.game = Game.setControlMode(this.game, 'temple');
    } else if (params.get('mode') === 'gaze') {
      this.game = Game.setControlMode(this.game, 'gaze');
    }

    this.ui = {
      screen: 'boot',
      transitionClass: 'slide-in-right',
      canvasWidth: this.viewport.width,
      canvasHeight: this.viewport.height,
      selectedPlanetId: '',
      colonizeTarget: null,
      expeditionTarget: null,
      activeEventId: '',
      activeEvent: null,
      selectedOptionIndex: -1,
      investment: 0,
      battleStageClass: 'stalemate',
      battleKind: 'battle',
      battleSignal: 'FLEET CONTACT · 轨道交火中',
      battleTargetName: '',
      battleTitle: '',
      battleSubtitle: '',
      returnArmed: false,
      resetArmed: false,
      travelData: null,
      selectedResult: null,
      colonizeCanStart: false,
      colonizeAvailable: 0,
      colonizeConfirmLabel: '确认殖民',
      toastVisible: false,
      toastText: '',
      menuStarted: false,
      starfieldSector: 0,
      focusedPlanetId: '',
      voiceListening: false,
      ttsSpeaking: false,
      gazeStarting: false,
      gazeActive: false,
      gazeFallback: false,
      tempTempleActive: false,
      gazeFocusId: '',
      gazeFocusLabel: '',
      tutorialIndex: 0,
      tutorialFromMenu: false,
      voiceCommandPageIndex: 0,
    };

    this.resumeScreen = BRIDGE_HUB_SCREEN;
    this.ambientTickerText = '深空中继在线';
    this.lastFocusContextKey = '';
    this.focusIndex = -1;
    this.focusTargetId = '';
    this.pendingTapTargetId = '';
    this.pendingCollapseZone = '';
    this.latestVm = null;
    this.lastActionExecutedAt = 0;
    this.templeInputState = createTempleInputState();
    this.singleTapTimer = null;
    this.singleTapToken = 0;
    this.tempTempleTimer = null;
    this.tempTempleToken = 0;
    this.tempTempleWakeAt = 0;
    this.tempTempleWakeViaRawTouch = false;
    this.pendingRestoreGazeAfterBattle = false;
    this.suppressGazeIdleCallback = false;
    this.toastTimer = null;
    this.battleTimer = null;
    this.bootTimer = null;
    this.clockTimer = null;
    this.autosaveTimer = null;
    this.mountedKind = '';
    this.mountedSubKey = '';
    this.simYawDeg = 0;
    this.simPitchDeg = 0;
    this.cutscene = new CutscenePlayer({ frameMs: 48 });

    this.bridgeConsole = new BridgeConsoleController({
      width: Math.max(220, this.viewport.width - 24),
      height: Math.max(180, this.viewport.height - 36),
      createCanvas: () => elements.viewport.querySelector('#bridgeConsoleCanvas')?.getContext('2d') || null,
      getViewModel: () => this.latestVm || {},
      onFocusChange: (targetId, slot) => {
        if (!this.isGazeControlActive() || this.ui.screen !== BRIDGE_HUB_SCREEN) return;
        this.ui.gazeFocusId = targetId || '';
        this.ui.gazeFocusLabel = slot
          ? (slot.kind === 'panel' ? `展开 ${slot.ordinal} ${slot.title}` : slot.title)
          : '';
        this.render();
      },
      onConfirm: (targetId, slot) => {
        if (!this.isGazeControlActive() || this.ui.screen !== BRIDGE_HUB_SCREEN) return false;
        if (slot && slot.kind === 'panel' && slot.zone) {
          this.goBridgeZone(slot.zone);
          return true;
        }
        return this.activateTargetById(targetId, { fromGaze: true });
      },
    });

    this.gaze = new GazeAimController({
      width: this.viewport.width,
      height: this.viewport.height,
      createCanvas: () => elements.canvas?.getContext('2d') || null,
      isInteractive: () => this.ui.screen !== 'boot' && this.ui.screen !== 'battle',
      isExternalCanvas: () => this.ui.screen === BRIDGE_HUB_SCREEN,
      onPoseUpdate: (yaw, pitch) => {
        if (this.ui.screen === BRIDGE_HUB_SCREEN && this.bridgeConsole?.active) {
          this.bridgeConsole.setGazeAngles(yaw, pitch);
        }
      },
      getTargets: () => buildGazeTargets(this.ui.screen, this.game, this.ui, this.viewport),
      onModeChange: (mode) => {
        if (this.suppressGazeIdleCallback && mode === 'idle') return;
        if (this.ui.tempTempleActive && mode !== 'idle') return;
        this.ui.gazeStarting = mode === 'starting';
        this.ui.gazeActive = mode === 'active';
        this.ui.gazeFallback = mode === 'fallback';
        this.render();
      },
      onFocusChange: (targetId, target) => {
        this.ui.gazeFocusId = targetId || '';
        this.ui.gazeFocusLabel = target?.label || '';
        this.render();
      },
      onConfirm: (targetId) => {
        if (!this.isGazeControlActive()) return false;
        return this.activateTargetById(targetId, { fromGaze: true });
      },
      onFallback: (message) => {
        this.showToast(message);
      },
    });

    this.tts = new VoiceTtsController({
      getMode: () => this.game?.settings?.ttsMode || 'critical',
      onSpeakingChange: (speaking) => {
        this.ui.ttsSpeaking = speaking;
        this.render();
      },
    });
    this.voiceListen = new VoiceListenController({
      onStateChange: (listening) => {
        this.ui.voiceListening = listening;
        this.render();
      },
      onTranscript: (transcript) => {
        if (!this.executeVoiceCommand(transcript)) {
          this.showToast(`未识别口令：${transcript}`);
        }
      },
      onError: (message) => this.showToast(message),
    });

    this.initialize();
  }

  isGazeControlActive() {
    return resolveControlMode(this.game) === 'gaze'
      && !this.ui.gazeFallback
      && !this.ui.tempTempleActive;
  }

  canEnterTempTempleMode() {
    if (this.ui.screen === 'boot' || this.ui.screen === 'battle') return false;
    return resolveControlMode(this.game) === 'gaze'
      && !this.ui.gazeFallback
      && !this.ui.tempTempleActive;
  }

  clearTempTempleTimer() {
    clearTimeout(this.tempTempleTimer);
    this.tempTempleTimer = null;
    this.tempTempleToken += 1;
  }

  scheduleTempTempleRestore(timeoutMs = TEMP_TEMPLE_TIMEOUT_MS) {
    if (!this.ui.tempTempleActive) return;
    if (resolveControlMode(this.game) !== 'gaze' || this.ui.gazeFallback) {
      this.clearTempTempleTimer();
      return;
    }
    this.clearTempTempleTimer();
    const token = this.tempTempleToken;
    const waitMs = Math.max(0, Number(timeoutMs) || TEMP_TEMPLE_TIMEOUT_MS);
    this.tempTempleTimer = setTimeout(() => {
      if (token !== this.tempTempleToken) return;
      this.tempTempleTimer = null;
      this.exitTempTempleMode({ reason: 'timeout' });
    }, waitMs);
  }

  touchTempTempleActivity() {
    if (!this.ui.tempTempleActive) return;
    this.pendingRestoreGazeAfterBattle = false;
    this.scheduleTempTempleRestore();
  }

  enterTempTempleMode({ fromRawTouch = false, now = Date.now() } = {}) {
    if (!this.canEnterTempTempleMode()) return false;
    const seededFocusId = this.ui.gazeFocusId || '';
    this.cancelPendingTempleTap();
    this.pendingRestoreGazeAfterBattle = false;
    this.tempTempleWakeAt = now;
    this.tempTempleWakeViaRawTouch = Boolean(fromRawTouch);

    this.suppressGazeIdleCallback = true;
    try {
      this.gaze.stop();
    } finally {
      this.suppressGazeIdleCallback = false;
    }

    if (seededFocusId) {
      const targets = this.getFocusTargets();
      if (findFocusIndex(targets, seededFocusId) >= 0) {
        this.focusTargetId = seededFocusId;
      }
    }

    this.ui.gazeStarting = false;
    this.ui.gazeActive = false;
    this.ui.gazeFallback = false;
    this.ui.gazeFocusId = '';
    this.ui.gazeFocusLabel = '';
    this.ui.tempTempleActive = true;
    this.render();
    this.syncBridgeConsoleRuntime(this.latestVm, true);
    this.scheduleTempTempleRestore();
    this.showToast(TEMP_TEMPLE_ENTER_TOAST, 3000);
    return true;
  }

  exitTempTempleMode({ reason = 'timeout', silent = false } = {}) {
    this.clearTempTempleTimer();
    this.tempTempleWakeAt = 0;
    this.tempTempleWakeViaRawTouch = false;
    if (!this.ui.tempTempleActive) return false;

    if (reason === 'timeout' && (this.ui.screen === 'boot' || this.ui.screen === 'battle')) {
      this.pendingRestoreGazeAfterBattle = true;
      return false;
    }

    this.pendingRestoreGazeAfterBattle = false;
    this.cancelPendingTempleTap();
    this.ui.tempTempleActive = false;

    if (reason === 'timeout' && resolveControlMode(this.game) === 'gaze' && !this.ui.gazeFallback) {
      this.syncControlModeRuntime();
      this.render();
      this.syncBridgeConsoleRuntime(this.latestVm, true);
      if (!silent) {
        this.showToast(TEMP_TEMPLE_RESTORE_TOAST, 3000);
      }
      return true;
    }
    return true;
  }

  initialize() {
    if (elements.canvas) {
      elements.canvas.width = this.viewport.width;
      elements.canvas.height = this.viewport.height;
      elements.canvas.style.width = `${this.viewport.width}px`;
      elements.canvas.style.height = `${this.viewport.height}px`;
    }

    const reconciled = Game.reconcileState(this.game, Date.now());
    this.game = reconciled.state;
    if (reconciled.changed) Game.persistState(this.game, this.storage);

    if (!this.game.started) {
      this.resumeScreen = 'opening';
    } else if (this.game.lastBattleResult) {
      this.ui.selectedResult = this.game.lastBattleResult;
      this.resumeScreen = 'result';
    } else if (this.game.fleet.expedition) {
      this.resumeScreen = 'travel';
    } else {
      this.resumeScreen = BRIDGE_HUB_SCREEN;
    }

    elements.app.addEventListener('pointermove', (event) => this.handlePointerMove(event));
    elements.app.addEventListener('click', (event) => this.handleViewportTap(event));
    elements.sim.addEventListener('click', (event) => this.handleGlassesSimClick(event));
    window.addEventListener('pointerdown', () => {
      this.tts?.retryPendingAutoplay?.();
    }, { passive: true });
    elements.simYaw?.addEventListener('input', () => {
      this.simYawDeg = Number(elements.simYaw.value) || 0;
      this.syncSliders();
      if (this.isGazeControlActive()) {
        this.gaze.setSimulatedAngles(degToRad(this.simYawDeg), degToRad(this.simPitchDeg));
      }
    });
    elements.simPitch?.addEventListener('input', () => {
      this.simPitchDeg = Number(elements.simPitch.value) || 0;
      this.syncSliders();
      if (this.isGazeControlActive()) {
        this.gaze.setSimulatedAngles(degToRad(this.simYawDeg), degToRad(this.simPitchDeg));
      }
    });
    window.addEventListener('pagehide', () => {
      this.bridgeConsole.stop();
      this.cutscene.stop();
      this.gaze.stop();
      this.stopTimers();
      if (this.game) Game.persistState(this.game, this.storage);
    });

    this.syncSliders();
    this.render();
    this.bootTimer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const skipTutorialParam = params.get('skipTutorial') === '1';
      this.syncControlModeRuntime();
      if (!skipTutorialParam && !this.game.started && !this.game.tutorialCompleted) {
        this.openTutorial(false);
      } else {
        this.ui.screen = 'menu';
        this.ui.transitionClass = 'slide-in-right';
        this.render();
      }
    }, 350);
    this.clockTimer = setInterval(() => this.tick(), 1000);
    this.autosaveTimer = setInterval(() => {
      if (this.game) Game.persistState(this.game, this.storage);
    }, 60 * 1000);
  }

  stopTimers() {
    clearInterval(this.clockTimer);
    clearInterval(this.autosaveTimer);
    clearTimeout(this.bootTimer);
    clearTimeout(this.battleTimer);
    clearTimeout(this.toastTimer);
    this.clearSingleTapTimer();
    this.clearTempTempleTimer();
  }

  syncControlModeRuntime() {
    const mode = resolveControlMode(this.game);
    if (mode === 'temple' || this.ui.tempTempleActive) {
      this.suppressGazeIdleCallback = true;
      try {
        this.gaze.stop();
      } finally {
        this.suppressGazeIdleCallback = false;
      }
      this.ui.gazeStarting = false;
      this.ui.gazeActive = false;
      this.ui.gazeFallback = false;
      this.ui.gazeFocusId = '';
      this.ui.gazeFocusLabel = '';
      return;
    }
    this.ui.gazeFallback = false;
    this.gaze.setViewport(this.viewport.width, this.viewport.height);
    if (!this.gaze.active || this.gaze.fallback) {
      this.gaze.start({ simulated: true });
    }
  }

  notifyGazeTransition(nextScreen = this.ui.screen, prevScreen = this.ui.screen) {
    if (this.gaze.active) {
      const fromHub = prevScreen === BRIDGE_HUB_SCREEN;
      const toHub = nextScreen === BRIDGE_HUB_SCREEN;
      this.gaze.beginTransitionDelay(this.gaze.transitionDelayMs, {
        snapCursor: fromHub,
      });
      if (toHub) {
        this.gaze.clearCanvas();
      } else if (fromHub && nextScreen !== 'boot' && nextScreen !== 'battle') {
        this.gaze.wake();
      }
    }
    this.ui.gazeFocusId = '';
    this.ui.gazeFocusLabel = '';
  }

  tick() {
    const now = Date.now();
    const reconciled = Game.reconcileState(this.game, now);
    this.game = reconciled.state;
    let shouldPersist = reconciled.changed;

    if (reconciled.arrived) {
      this.ui.selectedResult = this.game.lastBattleResult;
      Game.persistState(this.game, this.storage);
      this.showBattle();
      return;
    }

    if (this.ui.screen !== 'battle' && this.ui.screen !== 'result') {
      const ticker = Game.maybeAdvanceTicker(this.game, now);
      this.game = ticker.state;
      if (ticker.advanced) {
        shouldPersist = true;
        this.ambientTickerText = this.game.ticker.text;
      }
    }

    if (this.autoHarvest(now).ok) shouldPersist = true;
    if (shouldPersist) Game.persistState(this.game, this.storage);
    if (this.ui.screen === 'battle' || this.ui.screen === 'boot') return;
    if (this.ui.screen === BRIDGE_HUB_SCREEN && this.bridgeConsole?.transition) return;
    const needsTickRender = shouldPersist
      || this.ui.screen === 'travel'
      || this.ui.screen === BRIDGE_HUB_SCREEN
      || this.ui.screen === 'bridge-left'
      || (this.ui.screen === 'bridge-center' && Boolean(this.game.fleet?.expedition));
    if (needsTickRender) {
      this.render(now);
    }
  }

  syncSliders() {
    if (elements.simYaw) elements.simYaw.value = String(Math.round(this.simYawDeg));
    if (elements.simPitch) elements.simPitch.value = String(Math.round(this.simPitchDeg));
    if (elements.simYawVal) {
      const y = Math.round(this.simYawDeg);
      elements.simYawVal.textContent = `${y >= 0 ? '+' : ''}${y}°`;
    }
    if (elements.simPitchVal) {
      const p = Math.round(this.simPitchDeg);
      elements.simPitchVal.textContent = `${p >= 0 ? '+' : ''}${p}°`;
    }
  }

  handlePointerMove(event) {
    if (!this.isGazeControlActive()) return;
    const rect = elements.app.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (this.ui.screen === BRIDGE_HUB_SCREEN) {
      const yawDeg = Math.round(((x / this.viewport.width) - 0.5) * 44);
      const pitchDeg = Math.round((0.5 - (y / this.viewport.height)) * 28);
      this.simYawDeg = Math.max(-24, Math.min(24, yawDeg));
      this.simPitchDeg = Math.max(-16, Math.min(16, pitchDeg));
      this.gaze.setSimulatedAngles(degToRad(this.simYawDeg), degToRad(this.simPitchDeg));
      this.syncSliders();
      return;
    }
    this.gaze.setSimulatedCursor(x, y);
    this.simYawDeg = Math.round(((x / this.viewport.width) - 0.5) * 38);
    this.simPitchDeg = Math.round((0.5 - (y / this.viewport.height)) * 28);
    this.syncSliders();
  }

  handleGlassesSimClick(event) {
    const button = event.target.closest('[data-sim]');
    if (!button) return;
    const action = button.dataset.sim;
    if (action === 'toggle-mode') {
      this.toggleControlMode();
      return;
    }
    if (action === 'recenter') {
      this.recenterSpatial();
      return;
    }
    if (action === 'sim-fallback') {
      if (resolveControlMode(this.game) !== 'gaze') {
        this.showToast('当前已是镜腿模式。');
        return;
      }
      if (this.ui.gazeFallback) {
        this.ui.gazeFallback = false;
        this.syncControlModeRuntime();
        this.showToast('已恢复模拟视线传感器。');
      } else {
        this.gaze.stop();
        this.ui.gazeFallback = true;
        this.ui.gazeActive = false;
        this.ui.gazeFocusId = '';
        this.ui.gazeFocusLabel = '';
        this.showToast('已模拟传感器全部失效：自动降级为镜腿操控。');
      }
      this.render();
      this.syncBridgeConsoleRuntime(this.latestVm);
      return;
    }
    if (action === 'touch') this.dispatchTempleEvent('GlobalHook');
    if (action === 'swipe-up') this.dispatchTempleEvent('SwipeUp');
    if (action === 'swipe-down') this.dispatchTempleEvent('SwipeDown');
    if (action === 'tap') this.dispatchTempleEvent('Enter');
    if (action === 'double-tap') this.dispatchTempleEvent('DoubleTap');
    if (action === 'cycle-tts') {
      this.cycleTtsMode();
      return;
    }
    if (action === 'voice-send') {
      const text = elements.simVoiceInput?.value?.trim() || '';
      if (!text) {
        this.showToast('请输入模拟语音口令（例如：星图 / 定位月镜 / 建造）。');
        return;
      }
      if (!this.executeVoiceCommand(text)) {
        this.showToast(`未识别语音口令：${text}`);
      } else if (elements.simVoiceInput) {
        elements.simVoiceInput.value = '';
      }
    }
  }

  recenterSpatial() {
    this.simYawDeg = 0;
    this.simPitchDeg = 0;
    this.syncSliders();
    if (this.isGazeControlActive()) {
      this.gaze.recenter();
      if (this.ui.screen === BRIDGE_HUB_SCREEN && this.bridgeConsole?.active) {
        this.bridgeConsole.setGazeAngles(0, 0);
        this.bridgeConsole.requireMove();
      }
      this.showToast('视线准星已校准回正。');
    } else {
      this.showToast('当前为镜腿操控模式，无需校准视线。');
    }
  }

  handleViewportTap(event) {
    if (this.ui.screen === 'boot' || this.ui.screen === 'battle') return;
    // Strict mode separation: in active gaze mode, direct mouse clicks are blocked
    // so the preview accurately demonstrates pure dwell confirmation.
    if (this.isGazeControlActive()) {
      const consoleDwellSec = (BRIDGE_CONFIG.dwellMs / 1000).toFixed(1);
      this.showToast(
        this.ui.screen === BRIDGE_HUB_SCREEN
          ? `当前为视线模式：移动指针环视星盘、翼台与顶舱入口，停留 ${consoleDwellSec} 秒自动展开。`
          : '当前为视线控制模式：将指针移至按钮停留一圈确认（或点击下方切换镜腿）。',
      );
      return;
    }

    // In temple mode on the pseudo-3D console, clicking a 3D card expands/activates it directly.
    if (this.ui.screen === BRIDGE_HUB_SCREEN && event.target.id === 'bridgeConsoleCanvas') {
      const rect = event.target.getBoundingClientRect();
      const hitSlot = this.bridgeConsole.hitTestScreenPoint(event.clientX - rect.left, event.clientY - rect.top);
      if (hitSlot) {
        if (this.ui.tempTempleActive) this.touchTempTempleActivity();
        this.focusTargetId = hitSlot.id;
        this.bridgeConsole.setTempleFocus(hitSlot.id);
        this.activateTargetById(hitSlot.id);
      }
      return;
    }

    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    if (this.ui.tempTempleActive) this.touchTempTempleActivity();
    const action = actionEl.dataset.action;
    if (action === 'continue') this.continueFromMenu();
    if (action === 'toggle-control') this.toggleControlMode();
    if (action === 'cycle-tts') this.cycleTtsMode();
    if (action === 'go-voice-commands') this.goVoiceCommands();
    if (action === 'toggle-upkeep') this.toggleColonyUpkeep();
    if (action === 'open-tutorial') this.openTutorial(true);
    if (action === 'tutorial-select-mode') this.selectControlMode(actionEl.dataset.mode);
    if (action === 'tutorial-skip') this.skipTutorial();
    if (action === 'tutorial-next') this.nextTutorialSlide();
    if (action === 'voice-help-step') this.stepVoiceCommandPage(Number(actionEl.dataset.delta));
    if (action === 'reset') this.requestReset();
    if (action === 'exit') this.requestExit();
    if (action === 'start-colony') this.startColony(actionEl.dataset.planetId);
    if (action === 'go-console') this.goBridgeConsole(actionEl.dataset.fromZone);
    if (action === 'go-bridge') this.goBridgeZone(actionEl.dataset.zone);
    if (action === 'go-menu') this.goMenu();
    if (action === 'go-starfield') this.goStarfield();
    if (action === 'starfield-sector') this.selectStarfieldSector(Number(actionEl.dataset.sector));
    if (action === 'open-planet') this.openPlanet(actionEl.dataset.planetId);
    if (action === 'go-mail') this.goMail();
    if (action === 'go-travel') this.goTravel();
    if (action === 'go-trade') this.goTrade();
    if (action === 'build') this.buildFleet();
    if (action === 'repair') this.repairFleet();
    if (action === 'voice-listen') this.triggerVoiceListen();
    if (action === 'open-mail') this.openMailEvent(actionEl.dataset.eventId);
    if (action === 'mail-option') this.selectMailOption(Number(actionEl.dataset.optionIndex));
    if (action === 'mail-speak') this.toggleReadActiveMail();
    if (action === 'trade-offer') this.tradeOffer(actionEl.dataset.offerId);
    if (action === 'prepare-expedition') this.prepareExpedition(actionEl.dataset.planetId);
    if (action === 'open-colonize') this.openColonize();
    if (action === 'confirm-colonize') this.confirmColonize();
    if (action === 'return-colony') this.returnColony();
    if (action === 'adjust-investment') this.adjustInvestment(Number(actionEl.dataset.delta));
    if (action === 'confirm-expedition') this.confirmExpedition();
    if (action === 'finish-result') this.finishResult();
    if (action === 'go-back') this.goBack();
  }

  dispatchTempleEvent(code) {
    if (this.ui.screen === 'boot' || this.ui.screen === 'battle') return;
    const now = Date.now();
    const eventObj = { code };
    const isTouch = isTempleTouchSignal(eventObj);
    const gesture = templeGesture(eventObj);

    let justEnteredTempTemple = false;
    if (isTouch) {
      if (this.canEnterTempTempleMode()) {
        justEnteredTempTemple = this.enterTempTempleMode({
          fromRawTouch: !gesture,
          now,
        });
      } else if (this.ui.tempTempleActive) {
        this.touchTempTempleActivity();
      }
    }

    if (!gesture) return;
    const intent = templeIntent(eventObj, 'down', this.templeInputState, now);
    if (!intent || intent.type === 'consume') return;
    const isBack = intent.type === 'back' || (intent.type === 'tap' && intent.sequence === 'double');
    if (intent.type === 'previous') {
      this.tempTempleWakeViaRawTouch = false;
      this.cancelPendingTempleTap();
      this.moveFocus(-1);
      return;
    }
    if (intent.type === 'next') {
      this.tempTempleWakeViaRawTouch = false;
      this.cancelPendingTempleTap();
      this.moveFocus(1);
      return;
    }
    if (isBack) {
      this.tempTempleWakeViaRawTouch = false;
      this.cancelPendingTempleTap();
      this.goBack({ fromTempleBack: true, suppressMenuToast: justEnteredTempTemple });
      return;
    }
    if (intent.type === 'tap' && intent.sequence === 'single') {
      if (justEnteredTempTemple) {
        return;
      }
      if (
        this.tempTempleWakeViaRawTouch
        && this.tempTempleWakeAt
        && now - this.tempTempleWakeAt <= TEMP_TEMPLE_WAKE_TAP_SUPPRESS_MS
      ) {
        this.tempTempleWakeViaRawTouch = false;
        return;
      }
      this.tempTempleWakeViaRawTouch = false;
      this.scheduleSingleTap();
    }
  }

  clearSingleTapTimer() {
    clearTimeout(this.singleTapTimer);
    this.singleTapTimer = null;
    this.singleTapToken += 1;
  }

  cancelPendingTempleTap() {
    this.clearSingleTapTimer();
    this.pendingTapTargetId = '';
    clearPendingTap(this.templeInputState);
  }

  scheduleSingleTap() {
    this.clearSingleTapTimer();
    const token = this.singleTapToken;
    this.pendingTapTargetId = this.focusTargetId || '';
    const screenAtTap = this.ui.screen;
    this.singleTapTimer = setTimeout(() => {
      if (token !== this.singleTapToken) return;
      this.singleTapTimer = null;
      const targetId = this.pendingTapTargetId;
      this.pendingTapTargetId = '';
      clearPendingTap(this.templeInputState);
      if (this.ui.screen !== screenAtTap) return;
      this.activateFocusedTarget(targetId);
    }, DOUBLE_TAP_WINDOW_MS);
  }

  focusContextKey(screen = this.ui.screen) {
    if (screen === 'planet') return `planet:${this.ui.selectedPlanetId || ''}`;
    if (screen === 'mail-detail') return `mail-detail:${this.ui.activeEventId || ''}`;
    if (screen === 'starfield') return `starfield:${normalizeSectorIndex(this.ui.starfieldSector)}`;
    if (screen === 'tutorial') {
      const idx = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Math.floor(Number(this.ui.tutorialIndex) || 0)));
      const slide = TUTORIAL_SLIDES[idx] || TUTORIAL_SLIDES[0];
      return `tutorial:${slide?.id === 'controls' ? 'controls' : 'slide'}`;
    }
    return screen || 'boot';
  }

  getFocusActions() {
    return {
      continueFromMenu: () => this.continueFromMenu(),
      toggleControlMode: () => this.toggleControlMode(),
      selectControlMode: ({ mode } = {}) => this.selectControlMode(mode),
      cycleTtsMode: () => this.cycleTtsMode(),
      goVoiceCommands: () => this.goVoiceCommands(),
      toggleColonyUpkeep: () => this.toggleColonyUpkeep(),
      openTutorial: ({ fromMenu } = {}) => this.openTutorial(Boolean(fromMenu)),
      skipTutorial: () => this.skipTutorial(),
      nextTutorialSlide: () => this.nextTutorialSlide(),
      stepVoiceCommandPage: ({ delta }) => this.stepVoiceCommandPage(delta),
      requestReset: () => this.requestReset(),
      requestExit: () => this.requestExit(),
      startColony: ({ planetId }) => this.startColony(planetId),
      expandBridgeZone: ({ zone }) => this.expandBridgeZone(zone),
      goBridgeConsole: ({ fromZone }) => this.goBridgeConsole(fromZone),
      goBridgeZone: ({ zone }) => this.goBridgeZone(zone),
      goMenu: () => this.goMenu(),
      goStarfield: () => this.goStarfield(),
      selectStarfieldSector: ({ sector }) => this.selectStarfieldSector(sector),
      goMail: () => this.goMail(),
      goTravel: () => this.goTravel(),
      goTrade: () => this.goTrade(),
      goBack: () => this.goBack(),
      openPlanet: ({ planetId }) => this.openPlanet(planetId),
      prepareExpedition: ({ planetId }) => this.prepareExpedition(planetId),
      openColonize: () => this.openColonize(),
      confirmColonize: () => this.confirmColonize(),
      returnColony: () => this.returnColony(),
      buildFleet: () => this.buildFleet(),
      repairFleet: () => this.repairFleet(),
      openMailEvent: ({ eventId }) => this.openMailEvent(eventId),
      selectMailOption: ({ optionIndex }) => this.selectMailOption(optionIndex),
      toggleReadActiveMail: () => this.toggleReadActiveMail(),
      triggerVoiceListen: () => this.triggerVoiceListen(),
      tradeOffer: ({ offerId }) => this.tradeOffer(offerId),
      adjustInvestment: ({ delta }) => this.adjustInvestment(delta),
      confirmExpedition: () => this.confirmExpedition(),
      finishResult: () => this.finishResult(),
    };
  }

  getFocusTargets() {
    return buildFocusTargets(this.ui.screen, this.game, this.ui, this.getFocusActions());
  }

  resolveFocus(screen = this.ui.screen) {
    const targets = this.getFocusTargets();
    const contextKey = this.focusContextKey(screen);
    const contextChanged = contextKey !== this.lastFocusContextKey;
    let index = findFocusIndex(targets, this.focusTargetId);

    if (contextChanged) {
      this.cancelPendingTempleTap();
      index = findDefaultFocusIndex(targets);
    } else if (index < 0) {
      index = findDefaultFocusIndex(targets);
    }

    this.lastFocusContextKey = contextKey;
    this.focusIndex = index;
    const target = index >= 0 ? targets[index] : null;
    this.focusTargetId = target ? target.id : '';
    return { targets, target, index };
  }

  moveFocus(delta) {
    const focus = this.resolveFocus();
    if (!focus.targets.length) return;
    const nextIndex = focus.index < 0
      ? (delta < 0 ? focus.targets.length - 1 : findDefaultFocusIndex(focus.targets))
      : moveFocusIndex(focus.index, focus.targets.length, delta);
    const nextTarget = focus.targets[nextIndex];
    this.focusIndex = nextIndex;
    this.focusTargetId = nextTarget.id;
    this.render();
    if (this.ui.screen === BRIDGE_HUB_SCREEN && this.bridgeConsole?.active) {
      this.bridgeConsole.setTempleFocus(nextTarget.id);
    }
  }

  activateTargetById(targetId, options = {}) {
    const now = Date.now();
    if (!options.fromGaze && now - this.lastActionExecutedAt < 220) return false;
    const targets = this.getFocusTargets();
    const matched = targets.find((target) => target.id === targetId);
    if (!matched) return false;
    this.lastActionExecutedAt = now;
    const outcome = matched.run();
    return outcome === false ? false : true;
  }

  activateFocusedTarget(preferredId = '') {
    if (preferredId && this.activateTargetById(preferredId)) return;
    const focus = this.resolveFocus();
    if (!focus.target) return;
    this.lastActionExecutedAt = Date.now();
    focus.target.run();
  }

  showToast(text, durationMs = 2400) {
    clearTimeout(this.toastTimer);
    this.ui.toastText = text;
    this.ui.toastVisible = true;
    if (this.ui.screen === 'boot' || this.ui.screen === 'battle') {
      elements.toast.textContent = text;
      elements.toast.hidden = false;
    } else {
      elements.toast.hidden = true;
      this.render();
    }
    const delay = Math.max(800, Number(durationMs) || 2400);
    this.toastTimer = setTimeout(() => {
      this.ui.toastVisible = false;
      elements.toast.hidden = true;
      this.toastTimer = null;
      if (this.ui.screen !== 'boot' && this.ui.screen !== 'battle') {
        this.render();
      }
    }, delay);
  }

  persist() {
    Game.persistState(this.game, this.storage);
  }

  autoHarvest(now = Date.now()) {
    if (!this.game.started || !Game.getClaimWindow(this.game, now).ready) {
      return { ok: false };
    }
    const result = Game.claimAll(this.game, now);
    if (result.ok) {
      this.game = result.state;
      if (result.maintenanceShortage && !this.ui.ttsSpeaking) {
        this.tts.speakMaintenanceOverdue(now);
      }
    }
    return result;
  }

  syncCutsceneRuntime(vm) {
    const screen = this.ui.screen;
    const width = vm?.viewportWidth || Math.max(240, this.viewport.width - 24);
    if (screen === 'travel' && this.game?.fleet?.expedition) {
      const expedition = this.game.fleet.expedition;
      const total = Math.max(1000, expedition.arrivedAt - expedition.startedAt);
      if (!this.cutscene.active) {
        this.cutscene.start({
          mode: 'travel',
          width,
          height: 152,
          startedAt: expedition.startedAt,
          durationMs: total,
          getContext: () => elements.viewport.querySelector('#travelCanvas')?.getContext('2d') || null,
          getMeta: () => {
            const exp = this.game?.fleet?.expedition;
            if (!exp) return { progressRatio: 1 };
            const span = Math.max(1000, exp.arrivedAt - exp.startedAt);
            return {
              progressRatio: Math.max(0, Math.min(1, (Date.now() - exp.startedAt) / span)),
            };
          },
        });
      }
      return;
    }

    if (screen === 'battle' && this.ui.selectedResult) {
      if (!this.cutscene.active) {
        const result = this.ui.selectedResult;
        const isColonize = result.kind === 'colonize';
        const targetDef = PLANET_BY_ID[result.targetId];
        this.cutscene.start({
          mode: isColonize ? 'colonize' : 'battle',
          width,
          height: 224,
          startedAt: Date.now(),
          durationMs: isColonize ? 3600 : 4200,
          getContext: () => elements.viewport.querySelector('#battleCanvas')?.getContext('2d') || null,
          meta: {
            won: Boolean(result.won),
            cgType: result.cgType,
            originOwner: targetDef?.originOwner || 'starCore',
          },
        });
      }
      return;
    }

    this.cutscene.stop();
  }

  syncBridgeConsoleRuntime(vm, forceRestart = false) {
    if (this.ui.screen !== BRIDGE_HUB_SCREEN) {
      this.bridgeConsole.stop();
      return;
    }
    const width = vm?.viewportWidth || Math.max(220, this.viewport.width - 24);
    const height = vm?.viewportHeight || Math.max(180, this.viewport.height - 36);
    const isGaze = this.isGazeControlActive();
    this.bridgeConsole.setViewport(width, height);
    if (!this.bridgeConsole.active || forceRestart || this.bridgeConsole.isGazeMode !== isGaze) {
      const collapseFromZone = this.pendingCollapseZone || '';
      this.pendingCollapseZone = '';
      this.bridgeConsole.start({
        isGazeMode: isGaze,
        initialYaw: isGaze ? this.gaze.yaw : 0,
        initialPitch: isGaze ? this.gaze.pitch : 0,
        initialFocusId: this.focusTargetId || 'bridge-hub-center',
        collapseFromZone,
      });
    } else {
      this.bridgeConsole.markDirty();
    }
  }

  setScreen(screen, direction = 'forward') {
    const prevScreen = this.ui.screen;
    if (screen !== 'mail-detail' && screen !== 'tutorial') this.tts.stopLongPlayback();
    if (screen !== 'travel' && screen !== 'battle') this.cutscene.stop();
    if (screen !== BRIDGE_HUB_SCREEN) this.bridgeConsole.stop({ skipClear: true });
    if ((isBridgeHub(screen) || isBridgeZone(screen)) && this.autoHarvest(Date.now()).ok) this.persist();
    if (isBridgeHub(screen) || isBridgeZone(screen)) this.resumeScreen = screen;
    this.ui.screen = screen;
    this.notifyGazeTransition(screen, prevScreen);
    this.ui.transitionClass = direction === 'expand'
      ? 'panel-expand-in'
      : direction === 'back'
        ? 'slide-in-left'
        : 'slide-in-right';
    this.ui.returnArmed = false;
    this.ui.resetArmed = false;
    this.render();
  }

  continueFromMenu() {
    let screen = this.resumeScreen || (this.game.started ? BRIDGE_HUB_SCREEN : 'opening');
    if (screen === 'travel' && !this.game?.fleet?.expedition) screen = BRIDGE_HUB_SCREEN;
    if (screen === 'result' && !this.ui.selectedResult && !this.game?.lastBattleResult) screen = BRIDGE_HUB_SCREEN;
    if (isBridgeHub(screen)) {
      this.goBridgeConsole();
      return;
    }
    if (isBridgeZone(screen)) {
      this.goBridgeZone(screen);
      return;
    }
    if (screen === 'starfield') {
      this.goStarfield();
      return;
    }
    this.setScreen(screen, 'forward');
  }

  goMenu() {
    if (isBridgeHub(this.ui.screen) || isBridgeZone(this.ui.screen)) this.resumeScreen = this.ui.screen;
    this.setScreen('menu', 'back');
  }

  speakTutorialSlide(index = this.ui.tutorialIndex) {
    const clamped = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Math.floor(Number(index) || 0)));
    const slide = TUTORIAL_SLIDES[clamped];
    if (!slide || !slide.ttsText) return;
    this.tts.stopLongPlayback();
    if (this.game?.settings?.ttsMode === 'off') return;
    this.tts.speakInterruptible(slide.ttsText, {
      voice: slide.voice,
      rate: TUTORIAL_TTS_RATE,
      manual: true,
    });
  }

  openTutorial(fromMenu = false) {
    this.ui.tutorialIndex = 0;
    this.ui.tutorialFromMenu = Boolean(fromMenu);
    this.focusTargetId = 'tutorial-next';
    this.lastFocusContextKey = '';
    this.setScreen('tutorial', 'forward');
    this.speakTutorialSlide(0);
  }

  nextTutorialSlide() {
    const current = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(this.ui.tutorialIndex) || 0));
    if (current >= TUTORIAL_SLIDES.length - 1) {
      this.finishTutorial({ skipped: false });
      return;
    }
    this.ui.tutorialIndex = current + 1;
    this.ui.transitionClass = 'slide-in-right';
    this.render();
    this.speakTutorialSlide(this.ui.tutorialIndex);
  }

  prevTutorialSlide() {
    const current = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(this.ui.tutorialIndex) || 0));
    if (current <= 0) return;
    this.ui.tutorialIndex = current - 1;
    this.ui.transitionClass = 'slide-in-left';
    this.render();
    this.speakTutorialSlide(this.ui.tutorialIndex);
  }

  skipTutorial() {
    this.finishTutorial({ skipped: true });
  }

  finishTutorial({ skipped = false } = {}) {
    this.tts.stopLongPlayback();
    const fromMenu = Boolean(this.ui.tutorialFromMenu);
    this.ui.tutorialFromMenu = false;
    if (!this.game.tutorialCompleted) {
      this.game = Game.setTutorialCompleted(this.game, true);
      this.persist();
    }
    if (fromMenu) {
      this.setScreen('menu', 'back');
      if (skipped) this.showToast('已跳过新手教程。');
      return;
    }
    if (!this.game.started) {
      this.setScreen('opening', 'forward');
      this.showToast(skipped ? '已跳过教程，请选择第一颗殖民地。' : '教程完成，请选择第一颗殖民地。');
      return;
    }
    this.goBridgeConsole();
  }

  goVoiceCommands() {
    this.ui.voiceCommandPageIndex = 0;
    this.focusTargetId = 'voice-help-next';
    this.lastFocusContextKey = '';
    this.setScreen('voice-commands', 'forward');
  }

  stepVoiceCommandPage(delta = 1) {
    const total = VOICE_COMMAND_PAGES.length;
    const step = Number(delta) < 0 ? -1 : 1;
    this.ui.voiceCommandPageIndex = (((Number(this.ui.voiceCommandPageIndex) || 0) + step) % total + total) % total;
    this.ui.transitionClass = step < 0 ? 'slide-in-left' : 'slide-in-right';
    this.render();
  }

  selectControlMode(rawMode) {
    this.cancelPendingTempleTap();
    this.clearTempTempleTimer();
    this.tempTempleWakeAt = 0;
    this.tempTempleWakeViaRawTouch = false;
    this.pendingRestoreGazeAfterBattle = false;
    this.ui.tempTempleActive = false;
    const targetMode = rawMode === 'gaze' || rawMode === 'spatial' ? 'gaze' : 'temple';
    const prevMode = resolveControlMode(this.game);
    const onControlSlide = this.ui.screen === 'tutorial'
      && (TUTORIAL_SLIDES[Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Math.floor(Number(this.ui.tutorialIndex) || 0)))]?.id === 'controls');
    this.game = Game.setControlMode(this.game, targetMode);
    this.persist();
    if (targetMode === 'temple' && onControlSlide) {
      this.focusTargetId = 'tutorial-next';
    }
    this.syncControlModeRuntime();
    this.render();
    this.syncBridgeConsoleRuntime(this.latestVm, true);
    const consoleDwellSec = (BRIDGE_CONFIG.dwellMs / 1000).toFixed(1);
    if (onControlSlide) {
      this.showToast(targetMode === 'gaze'
        ? (prevMode === 'gaze'
          ? '当前已为视线控制（语音指令随时可用），注视「下一张」继续。'
          : '已选定视线控制（语音指令随时可用），转头瞄准「下一张」继续。')
        : '已选定镜腿操控（语音指令随时可用），可继续下一张。');
      return;
    }
    this.showToast(targetMode === 'gaze'
      ? `已切换为视线控制：注视全息台 ${consoleDwellSec} 秒展开。`
      : '已切换为镜腿操控：镜腿上下滑与单击操作。');
  }

  toggleControlMode() {
    const current = resolveControlMode(this.game);
    const next = current === 'gaze' ? 'temple' : 'gaze';
    this.selectControlMode(next);
  }

  cycleTtsMode() {
    const next = Game.cycleTtsMode(this.game.settings.ttsMode);
    this.game = Game.setTtsMode(this.game, next);
    if (next === 'off') this.tts.stopLongPlayback();
    this.persist();
    this.render();
    this.showToast(`语音播报已切换为：${TTS_MODE_LABELS[next]}。`);
  }

  toggleColonyUpkeep() {
    const enabled = !this.game.settings.colonyUpkeepEnabled;
    this.game = Game.setColonyUpkeepEnabled(this.game, enabled);
    this.persist();
    this.render();
    this.showToast(enabled ? '殖民地维持已开启。' : '殖民地维持已关闭。');
  }

  startColony(planetId) {
    const result = Game.startGame(this.game, planetId, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this.game = result.state;
    this.autoHarvest(Date.now());
    this.persist();
    this.resumeScreen = BRIDGE_HUB_SCREEN;
    this.pendingCollapseZone = '';
    this.focusTargetId = 'bridge-hub-center';
    this.lastFocusContextKey = '';
    this.setScreen(BRIDGE_HUB_SCREEN, 'forward');
    this.showToast(result.message);
  }

  goBridgeConsole(fromZone = '') {
    if (!this.game.started) {
      this.setScreen('opening', 'forward');
      return;
    }
    const sourceZone = isBridgeZone(fromZone)
      ? fromZone
      : (isBridgeZone(this.ui.screen) ? this.ui.screen : '');
    this.pendingCollapseZone = sourceZone;
    this.bridgeConsole.stop();
    const slot = sourceZone ? getSlotByZone(sourceZone) : null;
    this.focusTargetId = slot ? slot.id : 'bridge-hub-center';
    this.lastFocusContextKey = '';
    this.setScreen(BRIDGE_HUB_SCREEN, 'back');
  }

  expandBridgeZone(zone) {
    const normalized = normalizeBridgeZone(zone, 'bridge-center');
    const slot = getSlotByZone(normalized);
    if (this.ui.screen === BRIDGE_HUB_SCREEN && slot && this.bridgeConsole?.active) {
      this.bridgeConsole.triggerExpand(slot.id, () => {
        this.goBridgeZone(normalized);
      });
      return;
    }
    this.goBridgeZone(normalized);
  }

  goBridgeZone(zone) {
    if (zone === 'menu') {
      this.goMenu();
      return;
    }
    if (zone === BRIDGE_HUB_SCREEN) {
      this.goBridgeConsole();
      return;
    }
    if (!this.game.started) {
      this.setScreen('opening', 'forward');
      return;
    }
    const normalized = normalizeBridgeZone(zone, 'bridge-center');
    const fromHub = this.ui.screen === BRIDGE_HUB_SCREEN;
    this.focusTargetId = '';
    this.lastFocusContextKey = '';
    this.setScreen(normalized, fromHub ? 'expand' : 'back');
  }

  selectStarfieldSector(sector) {
    const next = normalizeSectorIndex(sector);
    if (next === this.ui.starfieldSector && this.ui.screen === 'starfield') return;
    this.notifyGazeTransition('starfield', this.ui.screen);
    this.focusTargetId = '';
    this.lastFocusContextKey = '';
    this.ui.starfieldSector = next;
    this.ui.focusedPlanetId = '';
    this.render();
  }

  goStarfield(planetId = '') {
    if (!this.game.started) {
      this.showToast('先选择第一颗殖民地。');
      return;
    }
    const anchor = PLANET_BY_ID[planetId]
      || (this.ui.screen === 'planet' ? PLANET_BY_ID[this.ui.selectedPlanetId] : null)
      || nextRecommendedPlanet(this.game, PLANETS)
      || PLANETS[0];
    this.ui.starfieldSector = planetSectorIndex(anchor.id);
    this.ui.focusedPlanetId = anchor.id;
    this.lastFocusContextKey = '';
    this.focusTargetId = `star-planet-${anchor.id}`;
    this.setScreen('starfield', this.ui.screen === 'planet' ? 'back' : 'forward');
  }

  openPlanet(planetId) {
    if (!PLANET_BY_ID[planetId]) return;
    this.ui.selectedPlanetId = planetId;
    this.setScreen('planet', 'forward');
  }

  openColonize() {
    const planet = PLANET_BY_ID[this.ui.selectedPlanetId];
    if (!planet || planet.originOwner !== 'unowned') return;
    this.ui.colonizeTarget = { id: planet.id, name: planet.name };
    this.setScreen('colonize', 'forward');
  }

  confirmColonize() {
    if (!this.ui.colonizeTarget) return;
    const targetId = this.ui.colonizeTarget.id;
    const result = Game.colonizePlanet(this.game, targetId, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this.game = result.state;
    this.persist();
    this.ui.colonizeTarget = null;
    this.ui.selectedPlanetId = targetId;
    this.ui.selectedResult = result.result;
    this.showColonizeCutscene();
  }

  showColonizeCutscene() {
    if (!this.ui.selectedResult) return;
    this.tts.stopLongPlayback();
    this.cutscene.stop();
    clearTimeout(this.battleTimer);
    const result = this.ui.selectedResult;
    this.ui.battleKind = 'colonize';
    this.ui.battleStageClass = result.cgType;
    this.ui.battleSignal = result.won ? 'COLONY DEPLOY · 殖民船轨道着陆中' : 'COLONY ABORT · 强行着陆失稳';
    this.ui.battleTargetName = result.targetName;
    this.ui.battleTitle = result.title;
    this.ui.battleSubtitle = result.won
      ? `${result.targetName} · 投入 ${result.investment} 舰转化殖民设施`
      : `${result.targetName} · 强行着陆折损 ${result.lostShips} 舰`;
    this.setScreen('battle', 'forward');
    this.battleTimer = setTimeout(() => {
      this.cutscene.stop();
      this.resumeScreen = 'bridge-center';
      this.setScreen('result', 'forward');
      this.tts.speakImmediate(0, formatBattleResultTts(result, Boolean(this.game.completedAt)));
      if (this.pendingRestoreGazeAfterBattle && this.ui.tempTempleActive) {
        this.exitTempTempleMode({ reason: 'timeout' });
      }
    }, 3600);
  }

  returnColony() {
    if (!this.ui.returnArmed) {
      this.ui.returnArmed = true;
      this.render();
      this.showToast('再次确认：归还后停止该行星产出。');
      return;
    }
    const result = Game.returnColony(this.game, this.ui.selectedPlanetId);
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this.game = result.state;
    this.persist();
    this.ui.returnArmed = false;
    this.render();
    this.showToast(result.message);
  }

  prepareExpedition(planetId = this.ui.selectedPlanetId) {
    const planet = PLANET_BY_ID[planetId];
    if (!planet || !planet.hostile) return;
    const max = Game.getMaxInvestment(this.game);
    this.ui.selectedPlanetId = planet.id;
    this.ui.expeditionTarget = { id: planet.id, name: planet.name };
    this.ui.investment = Math.min(planet.recommended, max);
    this.setScreen('expedition', 'forward');
  }

  adjustInvestment(delta) {
    const max = Game.getMaxInvestment(this.game);
    const next = Game.adjustExpeditionInvestment(this.ui.investment, delta, max);
    if (next === this.ui.investment) {
      this.showToast(delta < 0 ? '已达到最低投入。' : '已达到可用舰船上限。');
      return false;
    }
    this.ui.investment = next;
    this.render();
    return true;
  }

  confirmExpedition() {
    if (!this.ui.expeditionTarget || this.ui.investment <= 0) {
      this.showToast('请至少投入 1 艘舰船。');
      return;
    }
    const result = Game.startExpedition(this.game, this.ui.expeditionTarget.id, this.ui.investment, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this.game = result.state;
    this.persist();
    this.ui.travelData = buildTravelData(this.game, result.expedition, Date.now());
    this.resumeScreen = 'travel';
    this.setScreen('travel', 'forward');
    this.showToast(result.message);
    this.tts.speakImmediate(0, formatExpeditionDepartureTts(this.ui.expeditionTarget.name, result.expedition.durationSeconds));
  }

  showBattle() {
    if (!this.ui.selectedResult) return;
    this.tts.stopLongPlayback();
    this.cutscene.stop();
    clearTimeout(this.battleTimer);
    const result = this.ui.selectedResult;
    this.ui.battleKind = 'battle';
    this.ui.battleStageClass = result.cgType;
    this.ui.battleSignal = 'FLEET CONTACT · 轨道交火中';
    this.ui.battleTargetName = result.targetName;
    this.ui.battleTitle = result.title;
    this.ui.battleSubtitle = `${result.targetName} · 投入 ${result.investment} / 战损 ${result.lostShips}`;
    this.setScreen('battle', 'forward');
    this.battleTimer = setTimeout(() => {
      this.cutscene.stop();
      this.resumeScreen = 'bridge-center';
      this.setScreen('result', 'forward');
      this.tts.speakImmediate(0, formatBattleResultTts(result, Boolean(this.game.completedAt)));
      if (this.pendingRestoreGazeAfterBattle && this.ui.tempTempleActive) {
        this.exitTempTempleMode({ reason: 'timeout' });
      }
    }, 4200);
  }

  finishResult() {
    this.cutscene.stop();
    if (this.game.lastBattleResult) {
      this.game = Game.acknowledgeBattleResult(this.game);
      this.persist();
    }
    const finished = this.ui.selectedResult;
    this.ui.selectedResult = null;
    this.resumeScreen = 'bridge-center';
    if (finished && finished.kind === 'colonize' && finished.targetId && PLANET_BY_ID[finished.targetId]) {
      this.ui.selectedPlanetId = finished.targetId;
      this.setScreen('planet', 'back');
      return;
    }
    this.goBridgeZone('bridge-center');
  }

  goMail() {
    this.ui.activeEventId = '';
    this.setScreen('mail', 'forward');
  }

  openMailEvent(eventId) {
    const mail = this.game.pendingEvents.find((item) => item.id === eventId);
    if (!mail) return;
    this.tts.stopLongPlayback();
    this.ui.activeEventId = eventId;
    this.ui.activeEvent = mail;
    this.ui.selectedOptionIndex = -1;
    this.setScreen('mail-detail', 'forward');
    if (this.game.settings.ttsMode === 'full' && mail.ttsText) {
      this.tts.speakInterruptible(mail.ttsText, { voice: mail.voice, manual: false });
    }
  }

  selectMailOption(index, options = {}) {
    const activeEvent = this.game.pendingEvents.find((item) => item.id === this.ui.activeEventId);
    if (!activeEvent || !activeEvent.options[index]) return;
    const chosen = activeEvent.options[index];
    this.tts.stopLongPlayback();
    const result = Game.chooseEvent(this.game, activeEvent.id, index, Date.now());
    if (!result.ok) {
      this.showToast(result.message);
      return;
    }
    this.game = result.state;
    this.persist();
    this.ui.activeEventId = '';
    this.ui.activeEvent = null;
    this.setScreen('mail', 'back');
    this.showToast(result.message);
    if (options.fromVoiceCommand) {
      this.tts.speakImmediate(2, `已执行${chosen.label}。`, { fromVoiceCommand: true });
    }
  }

  toggleReadActiveMail() {
    if (this.ui.ttsSpeaking) {
      this.tts.stopLongPlayback();
      this.showToast('已停止朗读。');
      return;
    }
    if (this.game.settings.ttsMode === 'off') {
      this.showToast('语音播报已关闭。');
      return;
    }
    const mail = this.game.pendingEvents.find((item) => item.id === this.ui.activeEventId);
    if (!mail) return;
    this.tts.speakInterruptible(mail.ttsText || mail.body, { voice: mail.voice, manual: true });
  }

  goTravel() {
    if (!this.game.fleet.expedition) return;
    this.ui.travelData = buildTravelData(this.game, this.game.fleet.expedition, Date.now());
    this.setScreen('travel', 'forward');
  }

  goTrade() {
    this.setScreen('trade', 'forward');
  }

  tradeOffer(offerId) {
    const result = Game.tradeResources(this.game, offerId);
    if (!result.ok) {
      this.showToast(result.message);
      return false;
    }
    this.game = result.state;
    this.persist();
    this.render();
    this.showToast(result.message);
    return true;
  }

  buildFleet(options = {}) {
    const result = Game.buildShips(this.game);
    if (!result.ok) {
      this.showToast(result.message);
      return false;
    }
    this.game = result.state;
    this.persist();
    this.render();
    this.showToast(result.message);
    this.tts.speakImmediate(2, '已建造二十艘舰船。', { fromVoiceCommand: Boolean(options.fromVoiceCommand) });
    return true;
  }

  repairFleet(options = {}) {
    const result = Game.repairShips(this.game);
    if (!result.ok) {
      this.showToast(result.message);
      return false;
    }
    this.game = result.state;
    this.persist();
    this.render();
    this.showToast(result.message);
    this.tts.speakImmediate(2, `已维修${result.repaired}艘舰船。`, { fromVoiceCommand: Boolean(options.fromVoiceCommand) });
    return true;
  }

  triggerVoiceListen() {
    if (this.voiceListen.listening) {
      this.voiceListen.stop();
      this.showToast('已停止语音聆听。');
      return;
    }
    this.tts.stopLongPlayback();
    if (this.voiceListen.start()) {
      this.showToast('请说出指令（最长 6 秒）...');
    }
  }

  requestReset() {
    if (!this.ui.resetArmed) {
      this.ui.resetArmed = true;
      this.render();
      this.showToast('再次确认：将清空当前存档。');
      return;
    }
    this.clearTempTempleTimer();
    this.tempTempleWakeAt = 0;
    this.tempTempleWakeViaRawTouch = false;
    this.pendingRestoreGazeAfterBattle = false;
    this.ui.tempTempleActive = false;
    Game.resetSavedState(this.storage);
    this.game = Game.setTutorialCompleted(Game.createDefaultState(Date.now()), true);
    this.ui.selectedResult = null;
    this.ui.resetArmed = false;
    this.resumeScreen = 'opening';
    this.setScreen('opening', 'forward');
    this.syncControlModeRuntime();
    this.showToast('存档已重置。');
  }

  requestExit() {
    this.persist();
    this.showToast('浏览器预览模式不支持直接退出窗口。');
  }

  goBack(options = {}) {
    const screen = this.ui.screen;
    if (screen === 'boot' || screen === 'battle') return;
    if (screen === 'menu') {
      if (options && options.fromTempleBack && !options.suppressMenuToast) {
        this.showToast('已在主菜单，如需退出请选择「退出游戏」。');
      }
      return;
    }
    this.tts.stopLongPlayback();
    if (screen === 'tutorial') {
      const current = Math.max(0, Math.min(TUTORIAL_SLIDES.length - 1, Number(this.ui.tutorialIndex) || 0));
      if (current > 0) {
        this.prevTutorialSlide();
      } else if (this.ui.tutorialFromMenu) {
        this.finishTutorial(true);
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
      this.ui.activeEventId = '';
      this.setScreen('mail', 'back');
      return;
    }
    if (screen === 'mail') {
      this.goBridgeZone('bridge-left');
      return;
    }
    if (screen === 'planet') {
      this.goStarfield(this.ui.selectedPlanetId);
      return;
    }
    if (screen === 'colonize' || screen === 'expedition') {
      this.setScreen('planet', 'back');
      return;
    }
    if (screen === 'starfield' || screen === 'travel') {
      this.goBridgeZone('bridge-center');
      return;
    }
    if (screen === 'trade') {
      this.goBridgeZone('bridge-right');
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
      this.goMenu();
      return;
    }
    this.goBridgeConsole();
  }

  executeVoiceCommand(text) {
    const handled = this.runVoiceCommand(text);
    if (handled && this.ui.tempTempleActive) {
      this.touchTempTempleActivity();
    }
    return handled;
  }

  runVoiceCommand(text) {
    const cmd = parseVoiceCommand(text, {
      screen: this.ui.screen,
      activeEvent: this.game.pendingEvents.find((item) => item.id === this.ui.activeEventId) || null,
    });
    if (!cmd || cmd.type === 'blocked-battle') return false;
    if (cmd.type === 'tutorial-skip') {
      if (this.ui.screen === 'tutorial') { this.skipTutorial(); return true; }
      return false;
    }
    if (cmd.type === 'page-next') {
      if (this.ui.screen === 'tutorial') { this.nextTutorialSlide(); return true; }
      if (this.ui.screen === 'voice-commands') { this.stepVoiceCommandPage(1); return true; }
      return false;
    }
    if (cmd.type === 'page-prev') {
      if (this.ui.screen === 'tutorial') { this.prevTutorialSlide(); return true; }
      if (this.ui.screen === 'voice-commands') { this.stepVoiceCommandPage(-1); return true; }
      return false;
    }
    if (cmd.type === 'tts-stop') { this.tts.stopLongPlayback(); return true; }
    if (cmd.type === 'tts-read') { this.toggleReadActiveMail(); return true; }
    if (cmd.type === 'mail-option') { this.selectMailOption(cmd.optionIndex, { fromVoiceCommand: true }); return true; }
    if (cmd.type === 'confirm-expedition') { this.confirmExpedition(); return true; }
    if (cmd.type === 'maximize-investment') { this.ui.investment = Game.getMaxInvestment(this.game); this.render(); return true; }
    if (cmd.type === 'adjust-investment') { this.adjustInvestment(cmd.delta); return true; }
    if (cmd.type === 'attack-planet') { this.prepareExpedition(cmd.planetId); return true; }
    if (cmd.type === 'colonize-planet') { this.ui.selectedPlanetId = cmd.planetId; this.openColonize(); return true; }
    if (cmd.type === 'aim-next') { this.goStarfield(); return true; }
    if (cmd.type === 'aim-planet') { this.goStarfield(cmd.planetId); return true; }
    if (cmd.type === 'build-fleet') { this.buildFleet({ fromVoiceCommand: true }); return true; }
    if (cmd.type === 'repair-fleet') { this.repairFleet({ fromVoiceCommand: true }); return true; }
    if (cmd.type === 'nav-console') { this.goBridgeConsole(); return true; }
    if (cmd.type === 'nav-starfield') { this.goStarfield(); return true; }
    if (cmd.type === 'nav-bridge') { this.goBridgeZone(cmd.zone); return true; }
    if (cmd.type === 'nav-trade') { this.goTrade(); return true; }
    if (cmd.type === 'nav-mail') { this.goMail(); return true; }
    if (cmd.type === 'nav-voice-commands') { this.goVoiceCommands(); return true; }
    if (cmd.type === 'nav-tutorial') { this.openTutorial(this.ui.screen === 'menu' || Boolean(this.game?.started)); return true; }
    if (cmd.type === 'nav-menu') { this.goMenu(); return true; }
    if (cmd.type === 'set-control-mode') { this.selectControlMode(cmd.mode); return true; }
    if (cmd.type === 'toggle-control-mode') { this.toggleControlMode(); return true; }
    if (cmd.type === 'recenter') { this.recenterSpatial(); return true; }
    if (cmd.type === 'back') { this.goBack(); return true; }
    return false;
  }

  render(now = Date.now()) {
    const focus = this.resolveFocus(this.ui.screen);
    const vm = buildPageViewModel(this.game, this.ui, focus, now);
    const inv = this.ui.screen === 'expedition' && this.ui.expeditionTarget
      ? buildInvestmentView(this.game, this.ui.expeditionTarget.id, this.ui.investment)
      : null;
    if (inv) {
      this.ui.investment = inv.investment;
      Object.assign(vm, inv);
    }
    this.ui.colonizeCanStart = vm.colonizeCanStart;
    this.ui.colonizeAvailable = vm.colonizeAvailable;
    this.ui.colonizeConfirmLabel = vm.colonizeConfirmLabel;
    this.ui.menuStarted = vm.menuStarted;
    this.ui.focusedPlanetId = vm.focusedPlanetId;
    this.latestVm = vm;

    elements.app.className = `app-shell ${vm.isGazeControl ? 'mode-gaze' : 'mode-temple'}`;
    if (elements.canvas) {
      elements.canvas.className = `gaze-canvas ${vm.showGazeCanvas ? '' : 'gaze-canvas-hidden'}`;
    }

    if (elements.sensorBadge) {
      elements.sensorBadge.textContent = vm.isGazeControl
        ? (vm.isBridgeHub ? '视觉专注模式（环视星轨舰桥 · 停留展开）' : '视觉专注模式（面板已固定 · 停留确认）')
        : vm.tempTempleActive
          ? '临时镜腿操控（30秒无操作恢复视觉专注）'
          : vm.gazeFallback
            ? '传感器失效降级（镜腿接管）'
            : '镜腿操控模式（传感器已关闭）';
    }
    if (elements.simModeBtn) {
      elements.simModeBtn.textContent = vm.controlMode === 'gaze' ? '切换为镜腿操控' : '切换为视线控制';
    }
    if (elements.simFallbackBtn) {
      elements.simFallbackBtn.textContent = vm.gazeFallback ? '恢复模拟传感器' : '模拟传感器失效';
    }
    if (elements.simTtsBtn) {
      elements.simTtsBtn.textContent = `TTS: ${vm.ttsModeLabel}`;
    }

    // Top chrome
    elements.telemetry.hidden = !vm.showTicker;
    if (vm.showTicker) {
      elements.telemetry.innerHTML = `<span class="telemetry-copy">${escapeHtml(this.ambientTickerText)}</span>`;
    }

    elements.bridgeStrip.hidden = !vm.showBridgeTabs;
    if (vm.showBridgeTabs) {
      elements.bridgeStrip.innerHTML = vm.bridgeTabs.map((tab) => `
        <button class="${tab.className}" data-action="${tab.isMenu ? 'go-menu' : 'go-bridge'}" data-zone="${tab.id}">
          ${tab.focusId === vm.focusTargetId ? '▶ ' : ''}${escapeHtml(tab.label)}
        </button>
      `).join('');
    }

    elements.resources.hidden = !vm.showResources;
    if (vm.showResources) {
      elements.resources.innerHTML = vm.resourceItems.map((item) => `
        <div class="resource-cell">
          <img class="iso-icon iso-icon-sm" src="${escapeHtml(item.icon)}" alt="" />
          <span class="resource-key">${escapeHtml(item.label)}</span>
          <span class="${item.className}">${escapeHtml(item.value)}</span>
        </div>
      `).join('');
    }

    elements.control.hidden = !vm.showControlBar;
    elements.control.className = `control-bar ${vm.reticleLocked ? 'locked' : ''} ${this.ui.toastVisible ? 'toast-mode' : ''}`;
    if (vm.showControlBar) {
      elements.control.innerHTML = this.ui.toastVisible
        ? `<span class="control-toast-text">[提示] ${escapeHtml(this.ui.toastText)}</span>`
        : `
          <span class="control-prefix">${escapeHtml(vm.controlPrefix)}</span>
          <span class="control-position">${escapeHtml(vm.focusPosition)}</span>
          <span class="control-focus">${escapeHtml(vm.focusTargetLabel)}</span>
          <span class="control-help">${escapeHtml(vm.controlHelp)}</span>
        `;
    }

    this.renderViewport(vm);
    this.syncBridgeConsoleRuntime(vm);
    this.syncCutsceneRuntime(vm);
  }

  renderViewport(vm) {
    const f = (id) => (vm.focusTargetId === id ? 'focused' : '');
    const p = (id) => (vm.focusTargetId === id ? '▶ ' : '');

    // Pseudo-3D Spatial Bridge Console: keep canvas DOM mounted while on bridge-hub so 3D loop stays uninterrupted.
    if (vm.isBridgeHub) {
      if (this.mountedKind !== BRIDGE_HUB_SCREEN || !elements.viewport.querySelector('#bridgeConsoleCanvas')) {
        this.mountedKind = BRIDGE_HUB_SCREEN;
        this.mountedSubKey = '';
        elements.viewport.innerHTML = `
          <div class="bridge-console-screen" style="height: ${vm.viewportHeight}px;">
            <canvas
              id="bridgeConsoleCanvas"
              class="bridge-console-canvas"
              width="${vm.viewportWidth}"
              height="${vm.viewportHeight}"
              style="width: ${vm.viewportWidth}px; height: ${vm.viewportHeight}px;"
            ></canvas>
          </div>
        `;
      }
      return;
    }

    // Expanded Fixed Bridge Panels: forward-facing head-locked workspaces with explicit "返回控制台" button.
    if (vm.isBridge) {
      const screen = this.ui.screen;
      const shouldAnimate = this.mountedKind !== screen;
      const animClass = shouldAnimate ? this.ui.transitionClass : '';
      this.mountedKind = screen;
      this.mountedSubKey = '';

      if (screen === 'bridge-left') {
        elements.viewport.innerHTML = `
          <div class="screen screen-fill bridge-fixed-screen ${animClass}" style="height: ${vm.viewportHeight}px;">
            <div class="screen-head">
              <span class="screen-title">左舷 · 殖民总览</span>
              <span class="screen-kicker">${vm.totalOwned}/10 行星 · 已固定</span>
            </div>
            <div class="harvest-status">
              <div class="claim-copy">
                <span class="claim-title">行星产出自动入库</span>
                <span class="claim-meta">${vm.totalOwned} 颗己方星 · ${escapeHtml(vm.autoHarvestStatus)}</span>
                <span class="claim-meta">${escapeHtml(vm.colonyUpkeepLine)}</span>
              </div>
              <span class="claim-auto-status">自动</span>
            </div>
            <button class="mail-entry ${f('bridge-left-mail')}" data-action="go-mail">
              <img class="iso-icon iso-icon-md" src="/assets/icons/iso-mail.png" alt="" />
              <span class="mail-entry-label">${p('bridge-left-mail')}殖民邮件 · ${vm.mailPending} 封待处理</span>
              <span class="planet-enter">${vm.focusTargetId === 'bridge-left-mail' ? '●' : '›'}</span>
            </button>
            <div class="bridge-next-row">
              <span class="screen-meta bridge-next-meta">下一目标 · ${escapeHtml(vm.nextObjective)}</span>
            </div>
            ${vm.maintenanceWarning ? '<span class="objective-line">[!] 维持资源不足，建造与维修已锁定。</span>' : ''}
            <div class="screen-bottom-actions single">
              <button class="action-button bottom-btn quiet ${f('bridge-back-console')}" data-action="go-console" data-from-zone="bridge-left">
                ${p('bridge-back-console')}◄ 返回控制台
              </button>
            </div>
          </div>
        `;
        return;
      }

      if (screen === 'bridge-center') {
        elements.viewport.innerHTML = `
          <div class="screen screen-fill bridge-fixed-screen ${animClass}" style="height: ${vm.viewportHeight}px;">
            <div class="screen-head">
              <span class="screen-title">中枢 · 星域指挥</span>
              <span class="screen-kicker">${vm.totalOwned}/10 行星 · 已固定</span>
            </div>
            <div class="bridge-metrics-row">
              <div class="bridge-metric"><span class="bridge-metric-key">已占领</span><span class="bridge-metric-val">${vm.totalOwned}/10</span></div>
              <div class="bridge-metric"><span class="bridge-metric-key">可用舰船</span><span class="bridge-metric-val">${vm.availableShips}</span></div>
              <div class="bridge-metric"><span class="bridge-metric-key">待办邮件</span><span class="bridge-metric-val">${vm.mailPending}/3</span></div>
            </div>
            ${vm.hasActiveExpedition ? `
              <div class="bridge-objective-panel">
                <span class="bridge-objective-kicker">远征航行中 · 剩余 ${vm.travelData.secondsLeft} 秒</span>
                <span class="bridge-objective-title">目标：${escapeHtml(vm.travelData.targetName)} (${vm.travelData.progress}%)</span>
                <div class="travel-track"><div class="travel-progress" style="width: ${vm.travelData.progress}%;"></div></div>
              </div>
            ` : `
              <div class="bridge-objective-panel">
                <span class="bridge-objective-kicker">下一战略目标</span>
                <span class="bridge-objective-title">${escapeHtml(vm.nextObjectiveTitle)}</span>
                <span class="bridge-objective-meta">${escapeHtml(vm.nextObjectiveMeta)}</span>
              </div>
            `}
            <button class="action-button primary bridge-hero-btn ${f('bridge-center-starfield')}" data-action="go-starfield">
              <img class="iso-icon iso-icon-md" src="/assets/icons/iso-star.png" alt="" />
              <span>${p('bridge-center-starfield')}[ 展开全息星域 ]</span>
            </button>
            <div class="bridge-center-subrow ${vm.hasActiveExpedition ? 'dual' : 'single-right'}">
              ${vm.hasActiveExpedition ? `
                <button class="action-button quiet bridge-sub-btn ${f('bridge-center-travel')}" data-action="go-travel">
                  ${p('bridge-center-travel')}航行详情
                </button>
              ` : ''}
              <button class="action-button quiet bridge-sub-btn ${vm.hasActiveExpedition ? '' : 'bridge-voice-btn'} ${f('bridge-voice-listen')}" data-action="voice-listen">
                ${p('bridge-voice-listen')}${vm.voiceListening ? '聆听中...' : '语音指令'}
              </button>
            </div>
            <div class="screen-bottom-actions single">
              <button class="action-button bottom-btn quiet ${f('bridge-back-console')}" data-action="go-console" data-from-zone="bridge-center">
                ${p('bridge-back-console')}◄ 返回控制台
              </button>
            </div>
          </div>
        `;
        return;
      }

      elements.viewport.innerHTML = `
        <div class="screen screen-fill bridge-fixed-screen ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">右舷 · 舰队贸易</span>
            <span class="screen-kicker">科研 ${vm.researchValue} · ${vm.researchCostLabel} · 已固定</span>
          </div>
          <div class="fleet-hero">
            <img class="iso-icon iso-icon-lg" src="/assets/icons/iso-ships.png" alt="" />
            <span class="fleet-hero-number">${vm.availableShips}</span>
            <span class="fleet-hero-copy">总量 ${vm.totalShips} · ${escapeHtml(vm.fleetDamageLabel)}</span>
          </div>
          <div class="fleet-action-row-3">
            <button class="action-button primary fleet-btn ${f('bridge-right-build')}" data-action="build">${p('bridge-right-build')}建造 20</button>
            <button class="action-button fleet-btn ${f('bridge-right-repair')}" data-action="repair">${p('bridge-right-repair')}维修 10</button>
            <button class="action-button quiet fleet-btn ${f('bridge-right-trade')}" data-action="go-trade">${p('bridge-right-trade')}阵营贸易</button>
          </div>
          <div class="fleet-meta-block">
            <span class="fleet-cost-inline">建造：${escapeHtml(vm.buildCostLine)}</span>
            <span class="fleet-cost-inline">维修：${escapeHtml(vm.repairCostLine)}</span>
            <span class="fleet-cost-inline">阵营关系：${escapeHtml(vm.relationLine)}</span>
            ${vm.maintenanceWarning ? '<span class="objective-line">[!] 维持资源不足，建造与维修已锁定。</span>' : ''}
          </div>
          <div class="screen-bottom-actions single">
            <button class="action-button bottom-btn quiet ${f('bridge-back-console')}" data-action="go-console" data-from-zone="bridge-right">
              ${p('bridge-back-console')}◄ 返回控制台
            </button>
          </div>
        </div>
      `;
      return;
    }

    // Starfield 2-sector track: distinct in-viewport 2.5D PNG backdrops with directional slide-in!
    if (this.ui.screen === 'starfield') {
      if (this.mountedKind !== 'starfield') {
        this.mountedKind = 'starfield';
        this.mountedSubKey = '';
        this.lastStarfieldBgSector = -1;
        elements.viewport.innerHTML = `
          <div class="screen screen-fill starfield-screen ${this.ui.transitionClass}" style="height: ${vm.viewportHeight}px;">
            <div class="starfield-nav" id="sf-nav"></div>
            <div class="starfield-stage" style="height: ${vm.starfieldStageHeight}px;">
              <div id="sf-bg-slot"></div>
              <span class="starfield-sector-code" id="sf-code"></span>
              <div class="starfield-track" id="sf-track" style="width: ${vm.starfieldTrackWidth}px; height: ${vm.starfieldStageHeight}px; transform: translateX(${vm.starfieldTrackX}px);">
                <div class="starfield-sector-pane" id="sf-pane-0" style="width: ${vm.starfieldStageWidth}px; height: ${vm.starfieldStageHeight}px;">
                  <div id="sf-nodes-0"></div>
                </div>
                <div class="starfield-sector-pane" id="sf-pane-1" style="width: ${vm.starfieldStageWidth}px; height: ${vm.starfieldStageHeight}px;">
                  <div id="sf-nodes-1"></div>
                </div>
              </div>
            </div>
            <div class="starfield-card" id="sf-card"></div>
          </div>
        `;
      }
      if (this.lastStarfieldBgSector !== vm.starfieldSector) {
        const bgSlot = elements.viewport.querySelector('#sf-bg-slot');
        if (bgSlot) {
          const isOuter = vm.starfieldSector === 1;
          const src = isOuter ? '/assets/hud/starfield-disc-outer.png' : '/assets/hud/starfield-disc-inner.png';
          const anim = isOuter ? 'slide-in-right' : 'slide-in-left';
          bgSlot.innerHTML = `<img class="starfield-bg-img ${anim}" src="${src}" alt="" style="width: ${vm.starfieldStageWidth}px; height: ${vm.starfieldStageHeight}px;" />`;
        }
        this.lastStarfieldBgSector = vm.starfieldSector;
      }
      const code = elements.viewport.querySelector('#sf-code');
      if (code) {
        code.textContent = vm.starfieldSector === 1
          ? 'SEC-02 · DEEP RIM // HEX GRAVITY WELL'
          : 'SEC-01 · COLONY BELT // ORBITAL DISC';
      }
      const nav = elements.viewport.querySelector('#sf-nav');
      if (nav) {
        nav.innerHTML = `
          <button class="starfield-nav-btn ${vm.starfieldSector === 0 ? 'active' : ''} ${f('starfield-sector-0')}" data-action="starfield-sector" data-sector="0">
            ${p('starfield-sector-0')}${escapeHtml(vm.starfieldSectorLabels[0])}
          </button>
          <button class="starfield-nav-btn ${vm.starfieldSector === 1 ? 'active' : ''} ${f('starfield-sector-1')}" data-action="starfield-sector" data-sector="1">
            ${p('starfield-sector-1')}${escapeHtml(vm.starfieldSectorLabels[1])}
          </button>
          <button class="starfield-nav-btn quiet ${f('starfield-back')}" data-action="go-bridge" data-zone="bridge-center">
            ${p('starfield-back')}◄ 返回舰桥
          </button>
        `;
      }
      const track = elements.viewport.querySelector('#sf-track');
      if (track) {
        track.style.transform = `translateX(${vm.starfieldTrackX}px)`;
      }
      const renderNodes = (nodes) => nodes.map((node) => `
        <div class="${node.nodeClass}" style="${node.boxStyle}" data-action="open-planet" data-planet-id="${node.id}">
          <div class="star-node-top">
            <img class="star-holo-icon" src="${escapeHtml(node.holoIcon)}" alt="" />
            <span class="star-glyph">${escapeHtml(node.shortTag)}</span>
          </div>
          <span class="star-name">${escapeHtml(node.name)}</span>
        </div>
      `).join('');
      const nodes0 = elements.viewport.querySelector('#sf-nodes-0');
      const nodes1 = elements.viewport.querySelector('#sf-nodes-1');
      if (nodes0) nodes0.innerHTML = renderNodes(vm.starfieldInnerNodes);
      if (nodes1) nodes1.innerHTML = renderNodes(vm.starfieldOuterNodes);

      const card = elements.viewport.querySelector('#sf-card');
      if (card) {
        card.className = `starfield-card ${vm.focusedPlanetId ? 'locked' : ''}`;
        card.innerHTML = `<span class="starfield-card-text">${escapeHtml(vm.starfieldTargetCard)}</span>`;
      }
      return;
    }

    const screen = this.ui.screen;
    const subKey = `${screen}:${this.ui.selectedPlanetId}:${this.ui.activeEventId}:${this.ui.tutorialIndex}:${this.ui.voiceCommandPageIndex}`;
    const shouldAnimate = this.mountedKind !== screen || this.mountedSubKey !== subKey;
    const animClass = shouldAnimate ? this.ui.transitionClass : '';
    this.mountedKind = screen;
    this.mountedSubKey = subKey;

    if (screen === 'boot') {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill" style="height: ${vm.viewportHeight}px;">
          <div class="boot-screen">
            <span class="boot-title">英仙座远航</span>
            <span class="boot-caption">全息舰桥控制系统就绪中</span>
            <div class="boot-progress-track"><div class="boot-progress-fill"></div></div>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'menu') {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="menu-header">
            <span class="menu-eyebrow">本地远征存档 · ${vm.isGazeControl ? '视线控制模式' : (vm.tempTempleActive ? '临时镜腿模式' : '镜腿操控模式')}</span>
            <div class="menu-title-row">
              <img class="iso-icon iso-icon-md" src="/assets/icons/iso-star.png" alt="" />
              <span class="menu-title">英仙座远航</span>
            </div>
            <span class="menu-status">${escapeHtml(vm.menuStatus)}</span>
            <span class="menu-note">离线最多累计 30 分钟 · 稳定度越低维持越高</span>
          </div>
          <div class="menu-actions">
            <button class="action-button menu-btn primary ${f('menu-continue')}" data-action="continue">${p('menu-continue')}${escapeHtml(vm.menuPrimaryLabel)}</button>
            <button class="action-button menu-btn quiet ${f('menu-control-toggle')}" data-action="toggle-control">${p('menu-control-toggle')}${escapeHtml(vm.menuControlLabel)}</button>
            <button class="action-button menu-btn quiet ${f('menu-tts-toggle')}" data-action="cycle-tts">${p('menu-tts-toggle')}${escapeHtml(vm.menuTtsLabel)}</button>
            <button class="action-button menu-btn quiet ${f('menu-voice-commands')}" data-action="go-voice-commands">${p('menu-voice-commands')}语音指令列表</button>
            <button class="action-button menu-btn quiet ${f('menu-colony-upkeep')}" data-action="toggle-upkeep">${p('menu-colony-upkeep')}${escapeHtml(vm.menuUpkeepLabel)}</button>
            <button class="action-button menu-btn quiet ${f('menu-tutorial')}" data-action="open-tutorial">${p('menu-tutorial')}新手教程</button>
          </div>
          ${vm.menuStarted ? `
            <div class="menu-actions-tail">
              <button class="menu-btn ${vm.resetArmed ? 'action-button primary' : 'action-button quiet'} ${f('menu-reset')}" data-action="reset">${p('menu-reset')}${escapeHtml(vm.menuRestartLabel)}</button>
              <button class="action-button menu-btn quiet ${f('menu-exit')}" data-action="exit">${p('menu-exit')}退出游戏</button>
            </div>
          ` : `
            <button class="action-button menu-exit-solo quiet ${f('menu-exit')}" data-action="exit">${p('menu-exit')}退出游戏</button>
          `}
        </div>
      `;
      return;
    }

    if (screen === 'tutorial' && vm.tutorialSlide) {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="tutorial-stage" style="height: ${vm.tutorialStageHeight}px;">
            <img class="tutorial-slide-img" src="${escapeHtml(vm.tutorialSlide.image)}" alt="${escapeHtml(vm.tutorialSlide.title)}" />
          </div>
          ${vm.tutorialIsControlSlide ? `
            <div class="tutorial-mode-row">
              <button class="action-button tutorial-mode-btn ${vm.controlMode === 'temple' ? 'primary selected' : 'quiet'} ${f('tutorial-mode-temple')}" data-action="tutorial-select-mode" data-mode="temple">${p('tutorial-mode-temple')}${escapeHtml(vm.tutorialTempleLabel)}</button>
              <button class="action-button tutorial-mode-btn ${vm.controlMode === 'gaze' ? 'primary selected' : 'quiet'} ${f('tutorial-mode-gaze')}" data-action="tutorial-select-mode" data-mode="gaze">${p('tutorial-mode-gaze')}${escapeHtml(vm.tutorialGazeLabel)}</button>
            </div>
          ` : ''}
          <div class="screen-bottom-actions dual">
            <button class="action-button bottom-btn quiet ${f('tutorial-skip')}" data-action="tutorial-skip">${p('tutorial-skip')}全部跳过</button>
            <button class="action-button bottom-btn primary ${f('tutorial-next')}" data-action="tutorial-next">${p('tutorial-next')}${escapeHtml(vm.tutorialNextLabel)}</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'voice-commands' && vm.voiceCommandPage) {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">语音指令 · ${escapeHtml(vm.voiceCommandPage.title)}</span>
            <span class="screen-kicker">${escapeHtml(vm.voiceCommandPage.kicker)}</span>
          </div>
          <div class="voice-help-list">
            ${vm.voiceCommandPage.items.map((item) => `
              <div class="voice-help-row">
                <span class="voice-help-cmd">${escapeHtml(item.cmd)}</span>
                <span class="voice-help-desc">${escapeHtml(item.desc)}</span>
              </div>
            `).join('')}
          </div>
          <div class="screen-bottom-actions triple">
            <button class="action-button bottom-btn quiet ${f('voice-help-prev')}" data-action="voice-help-step" data-delta="-1">${p('voice-help-prev')}◄ 上一页</button>
            <button class="action-button bottom-btn quiet ${f('voice-help-back')}" data-action="go-menu">${p('voice-help-back')}返回菜单</button>
            <button class="action-button bottom-btn primary ${f('voice-help-next')}" data-action="voice-help-step" data-delta="1">${p('voice-help-next')}下一页 ►</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'opening') {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">建立第一座殖民地</span>
            <span class="screen-kicker">选择初始据点</span>
          </div>
          <span class="screen-copy opening-copy-bar">${vm.isGazeControl ? '瞄准初始行星停留一圈确认并进入全息控制台。' : '镜腿上下滑选择初始行星，单击确认进入全息控制台。'}</span>
          <div class="opening-list">
            ${vm.openingPlanets.map((item) => `
              <button class="${item.rowClass}" data-action="start-colony" data-planet-id="${item.id}">
                <span class="planet-index">${item.focusId === vm.focusTargetId ? '▶' : item.ordinal}</span>
                <div class="opening-copy">
                  <span class="opening-name">${escapeHtml(item.name)}</span>
                  <span class="opening-flavor">${escapeHtml(item.flavor)}</span>
                </div>
                <span class="opening-outputs">${escapeHtml(item.outputs)}</span>
                <span class="planet-enter">${item.focusId === vm.focusTargetId ? '●' : '›'}</span>
              </button>
            `).join('')}
          </div>
          <div class="screen-bottom-actions single">
            <button class="action-button bottom-btn quiet ${f('opening-back')}" data-action="go-menu">${p('opening-back')}返回主菜单</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'planet' && vm.selectedPlanet) {
      const sp = vm.selectedPlanet;
      const hasAction = sp.isEnemy || sp.canColonize || sp.canReturn;
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">${escapeHtml(sp.symbol)} ${escapeHtml(sp.name)}</span>
            <span class="screen-kicker">${escapeHtml(sp.owner)} · ${escapeHtml(sp.marker)}</span>
          </div>
          <div class="detail-clean">
            <span class="detail-clean-copy">${escapeHtml(sp.flavor)}</span>
            <div class="detail-clean-stats">
              <div class="detail-clean-stat"><span class="detail-clean-key">每分钟产出</span><span class="detail-clean-value">${escapeHtml(sp.output)}</span></div>
              <div class="detail-clean-stat"><span class="detail-clean-key">稳定度</span><span class="detail-clean-value">${sp.stability}</span></div>
              <div class="detail-clean-stat"><span class="detail-clean-key">科研值</span><span class="detail-clean-value">${sp.researchValue} / 100</span></div>
              ${sp.isOwned ? `<div class="detail-clean-stat"><span class="detail-clean-key">每分钟维持</span><span class="detail-clean-value">${escapeHtml(sp.upkeepLabel)} · ${escapeHtml(sp.upkeepMeta)}</span></div>` : ''}
              <div class="detail-clean-stat"><span class="detail-clean-key">${escapeHtml(sp.requirementLabel)}</span><span class="detail-clean-value">${escapeHtml(sp.recommendedLabel)}</span></div>
            </div>
          </div>
          <div class="screen-bottom-actions ${hasAction ? 'dual' : 'single'}">
            <button class="action-button bottom-btn quiet ${f('planet-back')}" data-action="go-back">${p('planet-back')}返回星域</button>
            ${sp.isEnemy ? `<button class="action-button bottom-btn primary ${f('planet-action')}" data-action="prepare-expedition" data-planet-id="${sp.id}">${p('planet-action')}配置远征</button>` : ''}
            ${sp.canColonize ? `<button class="action-button bottom-btn primary ${f('planet-action')}" data-action="open-colonize">${p('planet-action')}殖民</button>` : ''}
            ${sp.canReturn ? `<button class="bottom-btn ${this.ui.returnArmed ? 'action-button primary' : 'action-button quiet'} ${f('planet-action')}" data-action="return-colony">${p('planet-action')}${this.ui.returnArmed ? '再次确认归还' : '归还殖民地'}</button>` : ''}
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'colonize' && vm.colonizeTarget) {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">${escapeHtml(vm.colonizeTarget.name)}</span>
            <span class="screen-kicker">殖民确认</span>
          </div>
          <div class="expedition-clean">
            <div class="expedition-top">
              <div class="expedition-metric"><span class="expedition-metric-key">可用舰船</span><span class="expedition-metric-value">${vm.colonizeAvailable}</span></div>
              <div class="expedition-metric"><span class="expedition-metric-key">殖民需求</span><span class="expedition-metric-value">${vm.colonizeRequired}</span></div>
              <div class="expedition-metric"><span class="expedition-metric-key">预计结果</span><span class="expedition-metric-value">${escapeHtml(vm.colonizeStatusLabel)}</span></div>
            </div>
            <span class="colonize-alert ${vm.colonizeSufficient ? '' : 'risk'}">${escapeHtml(vm.colonizeAlertText)}</span>
          </div>
          <div class="screen-bottom-actions dual">
            <button class="action-button bottom-btn quiet ${f('colonize-back')}" data-action="go-back">${p('colonize-back')}返回</button>
            <button class="bottom-btn ${vm.colonizeCanStart ? 'action-button primary' : 'action-button disabled'} ${f('colonize-confirm')}" data-action="confirm-colonize">${p('colonize-confirm')}${escapeHtml(vm.colonizeConfirmLabel)}</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'mail') {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">殖民邮件</span>
            <span class="screen-kicker">${vm.mailPending}/3 待处理</span>
          </div>
          ${vm.mailEvents.length ? `
            <div class="mail-list">
              ${vm.mailEvents.map((item) => `
                <button class="${item.rowClass}" data-action="open-mail" data-event-id="${item.id}">
                  <span class="mail-index">${item.focusId === vm.focusTargetId ? '▶' : escapeHtml(item.index)}</span>
                  <div class="mail-copy">
                    <span class="mail-title">${escapeHtml(item.title)}</span>
                    <span class="mail-source">${escapeHtml(item.sourceLine)}</span>
                  </div>
                  <span class="planet-enter">${item.focusId === vm.focusTargetId ? '●' : '›'}</span>
                </button>
              `).join('')}
            </div>
          ` : '<div class="empty-box"><span>暂无待处理邮件</span><span>新邮件会自动抵达。</span></div>'}
          <div class="screen-bottom-actions single">
            <button class="action-button bottom-btn quiet ${f('mail-back')}" data-action="go-bridge" data-zone="bridge-left">${p('mail-back')}返回左舷总览</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'mail-detail' && vm.activeEvent) {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">${escapeHtml(vm.activeEvent.title)}</span>
            <span class="screen-kicker">${escapeHtml(vm.activeEvent.source)}</span>
          </div>
          <div class="mail-detail">
            <span class="mail-body">${escapeHtml(vm.activeEvent.displayBody)}</span>
            <div class="mail-options">
              ${vm.eventOptions.map((opt) => `
                <button class="${opt.className}" data-action="mail-option" data-option-index="${opt.index}">
                  <span>${opt.focusId === vm.focusTargetId ? '▶ ' : ''}${opt.ordinal} · ${escapeHtml(opt.label)}</span>
                  <span class="choice-preview">${escapeHtml(opt.preview)}</span>
                </button>
              `).join('')}
            </div>
          </div>
          <div class="screen-bottom-actions dual">
            <button class="action-button bottom-btn quiet ${f('mail-detail-speak')}" data-action="mail-speak">${p('mail-detail-speak')}${vm.ttsSpeaking ? '停止朗读' : '朗读邮件'}</button>
            <button class="action-button bottom-btn quiet ${f('mail-detail-back')}" data-action="go-back">${p('mail-detail-back')}返回邮箱</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'trade') {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">阵营贸易</span>
            <span class="screen-kicker trade-relations">海帕 ${vm.relationStarCore} · 陆巡 ${vm.relationHeavyWall}</span>
          </div>
          <div class="trade-list">
            ${vm.tradeOffers.map((item) => `
              <button class="${item.rowClass}" data-action="trade-offer" data-offer-id="${item.id}">
                <div class="trade-copy">
                  <span class="trade-title">${item.focusId === vm.focusTargetId ? '▶ ' : ''}${escapeHtml(item.faction)} / ${escapeHtml(item.name)}</span>
                  <span class="trade-meta">${escapeHtml(item.meta)}</span>
                </div>
                <span class="trade-price">${escapeHtml(item.price)}</span>
                <span class="trade-go">交换</span>
              </button>
            `).join('')}
          </div>
          <div class="screen-bottom-actions single">
            <button class="action-button bottom-btn quiet ${f('trade-back')}" data-action="go-bridge" data-zone="bridge-right">${p('trade-back')}返回右舷舰队</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'expedition' && vm.expeditionTarget) {
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">${escapeHtml(vm.expeditionTarget.name)}</span>
            <span class="screen-kicker">敌对目标 · ${escapeHtml(vm.expeditionTarget.tierLabel)}</span>
          </div>
          <div class="expedition-clean">
            <div class="expedition-top">
              <div class="expedition-metric"><span class="expedition-metric-key">可用舰船</span><span class="expedition-metric-value">${vm.availableShips}</span></div>
              <div class="expedition-metric"><span class="expedition-metric-key">推荐投入</span><span class="expedition-metric-value">${vm.expeditionTarget.recommended}</span></div>
              <div class="expedition-metric"><span class="expedition-metric-key">预计胜率</span><span class="expedition-metric-value">${vm.expeditionWinChance}%</span></div>
            </div>
            <span class="expedition-alert">${escapeHtml(vm.expeditionDanger)}</span>
            <span class="expedition-rule">步进 10（不足 10 艘可全额投入）；每船耗人/能/合各 1。</span>
            <div class="investment-clean">
              <button class="action-button invest-step-btn ${f('expedition-minus')}" data-action="adjust-investment" data-delta="-10">${p('expedition-minus')}-10</button>
              <div class="investment-value-clean">
                <span class="investment-value-number">${vm.investment}</span>
                <span class="investment-value-caption">出征舰船 / 上限 ${vm.investmentMax}</span>
              </div>
              <button class="action-button invest-step-btn ${f('expedition-plus')}" data-action="adjust-investment" data-delta="10">${p('expedition-plus')}+10</button>
            </div>
          </div>
          <div class="screen-bottom-actions dual">
            <button class="action-button bottom-btn quiet ${f('expedition-back')}" data-action="go-back">${p('expedition-back')}返回</button>
            <button class="bottom-btn ${vm.investment > 0 ? 'action-button primary' : 'action-button disabled'} ${f('expedition-confirm')}" data-action="confirm-expedition">${p('expedition-confirm')}确认远征</button>
          </div>
        </div>
      `;
      return;
    }

    if (screen === 'travel' && vm.travelData) {
      if (shouldAnimate || !elements.viewport.querySelector('#travelCanvas')) {
        elements.viewport.innerHTML = `
          <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
            <div class="screen-head">
              <span class="screen-title">远征舰队跃迁中</span>
              <span class="screen-kicker" id="travel-sec">剩余 ${vm.travelData.secondsLeft} 秒</span>
            </div>
            <div class="travel-warp-box">
              <canvas id="travelCanvas" class="travel-canvas" width="${vm.viewportWidth}" height="152" style="width: ${vm.viewportWidth}px; height: 152px;"></canvas>
            </div>
            <div class="travel-stage">
              <div class="travel-endpoints"><span>${escapeHtml(vm.travelData.fromLabel)}</span><span class="travel-right">${escapeHtml(vm.travelData.toLabel)}</span></div>
              <div class="travel-track"><div class="travel-progress" id="travel-bar" style="width: ${vm.travelData.progress}%;"></div></div>
              <div class="travel-caption"><span>黑洞虫洞航道</span><span class="travel-right" id="travel-pct">${vm.travelData.progress}%</span></div>
            </div>
            <div class="screen-bottom-actions single">
              <button class="action-button bottom-btn primary ${f('travel-bridge')}" id="travel-bridge-btn" data-action="go-bridge" data-zone="bridge-center">${p('travel-bridge')}返回中枢等待</button>
            </div>
          </div>
        `;
      } else {
        const secEl = elements.viewport.querySelector('#travel-sec');
        const barEl = elements.viewport.querySelector('#travel-bar');
        const pctEl = elements.viewport.querySelector('#travel-pct');
        const btnEl = elements.viewport.querySelector('#travel-bridge-btn');
        if (secEl) secEl.textContent = `剩余 ${vm.travelData.secondsLeft} 秒`;
        if (barEl) barEl.style.width = `${vm.travelData.progress}%`;
        if (pctEl) pctEl.textContent = `${vm.travelData.progress}%`;
        if (btnEl) {
          btnEl.className = `action-button bottom-btn primary ${f('travel-bridge')}`;
          btnEl.textContent = `${p('travel-bridge')}返回中枢等待`;
        }
      }
      return;
    }

    if (screen === 'battle') {
      if (shouldAnimate || !elements.viewport.querySelector('#battleCanvas')) {
        elements.viewport.innerHTML = `
          <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
            <div class="battle-stage ${escapeHtml(this.ui.battleStageClass)}">
              <div class="battle-hud-top">
                <span class="battle-signal">${escapeHtml(this.ui.battleSignal)}</span>
                <span class="screen-kicker">${escapeHtml(this.ui.battleTargetName)}</span>
              </div>
              <div class="battle-cg">
                <canvas id="battleCanvas" class="battle-canvas" width="${vm.viewportWidth}" height="224" style="width: ${vm.viewportWidth}px; height: 224px;"></canvas>
              </div>
              <div class="battle-hud-bottom">
                <span class="battle-title">${escapeHtml(this.ui.battleTitle)}</span>
                <span class="battle-subtitle">${escapeHtml(this.ui.battleSubtitle)}</span>
              </div>
            </div>
          </div>
        `;
      }
      return;
    }

    if (screen === 'result' && vm.resultData) {
      const r = vm.resultData;
      elements.viewport.innerHTML = `
        <div class="screen screen-fill ${animClass}" style="height: ${vm.viewportHeight}px;">
          <div class="screen-head">
            <span class="screen-title">${escapeHtml(r.headerTitle)}</span>
            <span class="screen-kicker">${escapeHtml(r.wonLabel)}</span>
          </div>
          <div class="result-layout">
            <div class="result-hero">
              <span class="result-title">${escapeHtml(r.title)}</span>
              <span class="result-copy">${escapeHtml(r.text)}</span>
              <span class="screen-meta">${escapeHtml(r.objective)}</span>
            </div>
            <div class="result-stats">
              <div class="open-panel">
                <div class="panel-line"><span class="panel-line-label">目标</span><span class="panel-line-value">${escapeHtml(r.targetName)}</span></div>
                <div class="panel-line"><span class="panel-line-label">投入</span><span class="panel-line-value">${r.investment} / ${r.recommended}</span></div>
                <div class="panel-line"><span class="panel-line-label">损耗</span><span class="panel-line-value">${r.lostShips} 舰</span></div>
                <div class="panel-line"><span class="panel-line-label">新产出</span><span class="panel-line-value">${escapeHtml(r.outputText)}</span></div>
              </div>
            </div>
          </div>
          <div class="screen-bottom-actions single">
            <button class="action-button bottom-btn primary ${f('result-finish')}" data-action="finish-result">${p('result-finish')}${r.kind === 'colonize' ? '返回行星详情' : '返回舰桥'}</button>
          </div>
        </div>
      `;
    }
  }
}

new GlassesPreview();
