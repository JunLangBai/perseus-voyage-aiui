import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Game from '../game/engine.js';
import { createTempleInputState, DOUBLE_TAP_WINDOW_MS } from '../interaction/temple.js';
import { buildPageViewModel } from '../ui/view-model.js';

const projectRoot = path.resolve(import.meta.dirname, '..');
const pageDirectory = path.join(projectRoot, 'pages', 'index');
const ink = readFileSync(path.join(pageDirectory, 'index.ink'), 'utf8');
const rawSetup = ink.match(/<script setup>\s*([\s\S]*?)\s*<\/script>/)?.[1];
assert.ok(rawSetup, 'Page <script setup> must exist');
const setup = rawSetup.replace(
  /import\s+wx\s+from\s+['"]wx['"];?/,
  'const wx = new Proxy({}, { get(_, prop) { return globalThis.wx?.[prop]; } });',
);

const temporaryModule = path.join(pageDirectory, `.focus-test-${process.pid}.mjs`);
writeFileSync(temporaryModule, setup, 'utf8');
const moduleUrl = `${pathToFileURL(temporaryModule).href}?test=${Date.now()}`;
const { default: pageDefinition } = await import(moduleUrl);

after(() => {
  rmSync(temporaryModule, { force: true });
});

class FakeOrientationSensor {
  constructor(options) {
    this.options = options;
    this.listeners = new Map();
    this.started = 0;
    this.stopped = 0;
    this.hasReading = true;
    this.quaternion = [0, 0, 0, 1];
  }

  addEventListener(name, listener) {
    this.listeners.set(name, listener);
  }

  removeEventListener(name, listener) {
    if (this.listeners.get(name) === listener) this.listeners.delete(name);
  }

  start() {
    this.started += 1;
  }

  stop() {
    this.stopped += 1;
  }

  emit(name) {
    this.listeners.get(name)?.();
  }
}

function createFakeCanvasContext() {
  return {
    clearRect() {},
    beginPath() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    flush() {},
  };
}

function createPage(screen, controlMode = 'temple') {
  const page = {
    ...pageDefinition,
    data: structuredClone(pageDefinition.data),
    setData(patch, callback) {
      Object.assign(this.data, patch);
      if (callback) callback();
    },
    renderAll(now = Date.now()) {
      this.renderCount = (this.renderCount || 0) + 1;
      if (!this._game) return;
      const focus = this.resolveFocus(this.data.screen);
      const patch = buildPageViewModel(
        this._game,
        { ...this.data, selectedResult: this._selectedResult },
        focus,
        now,
      );
      this.setData(patch);
    },
  };
  page._viewport = { width: 480, height: 352 };
  page.data.screen = screen;
  page._focusContextKey = '';
  page._focusIndex = -1;
  page._focusTargetId = '';
  page._pendingTapTargetId = '';
  page._pendingTapScreen = '';
  page._lastTempleKeyAt = 0;
  page._lastNativeTapAt = 0;
  page._lastActionExecutedAt = 0;
  page._templeInputState = createTempleInputState();
  page._singleTapTimer = null;
  page._singleTapToken = 0;
  page._game = Game.setControlMode(Game.createDefaultState(), controlMode);
  page.renderAll();
  return page;
}

test('menu and opening screens expose deterministic focus targets including control mode and TTS toggles', () => {
  const page = createPage('menu', 'temple');
  assert.equal(page.resolveFocus().target.id, 'menu-continue');
  const ids = page.getFocusTargets().map((t) => t.id);
  assert.ok(ids.includes('menu-control-toggle'));
  assert.ok(ids.includes('menu-tts-toggle'));
  assert.ok(ids.includes('menu-colony-upkeep'));
  assert.ok(ids.includes('menu-exit'));
  assert.equal(ids.includes('menu-reset'), false, 'first-play unstarted menu must omit menu-reset');
  assert.match(ink, /class="menu-actions-tail"/);
  assert.match(ink, /class="action-button menu-exit-solo/);
  assert.doesNotMatch(ink, /menu-exit-wide/);
  const firstPlayExit = page.getCurrentGazeTargets().find((t) => t.id === 'menu-exit');
  assert.equal(firstPlayExit?.width, 456, 'first-play exit button gaze hit box must span the full single row');

  page.data.screen = 'opening';
  assert.equal(page.resolveFocus().target.id, 'opening-tide-3');
  page.moveFocus(1);
  assert.equal(page._focusTargetId, 'opening-red-sand-9');
  page.moveFocus(-1);
  assert.equal(page._focusTargetId, 'opening-tide-3');
  assert.ok(page.getFocusTargets().some((t) => t.id === 'opening-back'));
});

test('menu toggles strictly between Gaze Control and Temple Control and persists settings immediately', () => {
  const page = createPage('menu', 'gaze');
  let saves = 0;
  let toast = '';
  page.persist = () => {
    saves += 1;
    return true;
  };
  page.showToast = (message) => {
    toast = message;
  };

  assert.equal(page._game.settings.controlMode, 'gaze');
  assert.equal(page.data.menuControlLabel, '操控模式：视线控制');

  // Switch to pure temple mode -> stops gaze controller & sensors completely
  page.toggleControlMode();
  assert.equal(page._game.settings.controlMode, 'temple');
  assert.equal(page._game.settings.gazeControlEnabled, false);
  assert.equal(page.data.isTempleControl, true);
  assert.equal(page.data.isGazeControl, false);
  assert.equal(page.data.showGazeCanvas, false);
  assert.equal(page.data.menuControlLabel, '操控模式：镜腿操控');
  assert.equal(saves, 1);
  assert.match(toast, /镜腿操控/);

  // Switch back to gaze mode
  page.toggleControlMode();
  assert.equal(page._game.settings.controlMode, 'gaze');
  assert.equal(saves, 2);

  // TTS and upkeep toggles
  assert.equal(page._game.settings.ttsMode, 'critical');
  page.cycleTtsMode();
  assert.equal(page._game.settings.ttsMode, 'full');
  page.cycleTtsMode();
  assert.equal(page._game.settings.ttsMode, 'off');
  page.cycleTtsMode();
  assert.equal(page._game.settings.ttsMode, 'critical');
  assert.equal(saves, 5);

  page.toggleColonyUpkeep();
  assert.equal(page._game.settings.colonyUpkeepEnabled, false);
  assert.equal(saves, 6);
});

test('STRICT MODE SEPARATION: temple mode never starts sensors, switches bridge panes & starfield sectors via temple with smooth slide offsets', () => {
  let sensorConstructed = 0;
  let awarenessCalls = 0;
  const previousOrientation = globalThis.AbsoluteOrientationSensor;
  const previousGyro = globalThis.Gyroscope;
  globalThis.AbsoluteOrientationSensor = class extends FakeOrientationSensor {
    constructor(opts) {
      super(opts);
      sensorConstructed += 1;
    }
  };
  globalThis.Gyroscope = class extends FakeOrientationSensor {
    constructor(opts) {
      super(opts);
      sensorConstructed += 1;
    }
  };

  try {
    const page = createPage('bridge-left', 'temple');
    page.enableWorldAwareness = () => { awarenessCalls += 1; };
    page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
    page.persist = () => true;
    page.showToast = () => {};

    assert.equal(page.syncControlModeRuntime(), false);
    assert.equal(sensorConstructed, 0, 'temple mode must NEVER start orientation or gyro sensors');
    assert.equal(awarenessCalls, 0, 'temple mode must NEVER call enableWorldAwareness');
    assert.equal(page.data.showGazeCanvas, false);

    // Bridge-left exposes bridge tabs AND menu tab directly in temple focus list (no head turning!)
    const leftIds = page.getFocusTargets().map((t) => t.id);
    assert.ok(leftIds.includes('bridge-left-mail'));
    assert.ok(leftIds.includes('bridge-tab-bridge-center'));
    assert.ok(leftIds.includes('bridge-tab-bridge-right'));
    assert.ok(leftIds.includes('bridge-tab-menu'));
    assert.equal(page.data.bridgeTrackX, 0);

    // Swipe down once onto bridge-tab-bridge-center and activate -> slides horizontally to -456px!
    page.moveFocus(1);
    assert.equal(page._focusTargetId, 'bridge-tab-bridge-center');
    page.activateFocusedTarget();
    assert.equal(page.data.screen, 'bridge-center');
    assert.equal(page.data.bridgeTrackX, -456);

    // Switch to bridge-right via temple tab -> slides horizontally to -912px!
    page._lastActionExecutedAt = 0;
    page.activateTargetById('bridge-tab-bridge-right');
    assert.equal(page.data.screen, 'bridge-right');
    assert.equal(page.data.bridgeTrackX, -912);

    // Enter starfield from bridge-center -> dual-sector horizontal slide (0 -> -456px)
    page.goStarfield();
    assert.equal(page.data.screen, 'starfield');
    assert.equal(page.data.starfieldSector, 0);
    assert.equal(page.data.starfieldTrackX, 0);

    page._lastActionExecutedAt = 0;
    page.activateTargetById('starfield-sector-1');
    assert.equal(page.data.starfieldSector, 1);
    assert.equal(page.data.starfieldTrackX, -456);

    // Return to bridge-center via starfield-back
    page._lastActionExecutedAt = 0;
    page.activateTargetById('starfield-back');
    assert.equal(page.data.screen, 'bridge-center');
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.Gyroscope = previousGyro;
  }
});

test('STRICT MODE SEPARATION: active gaze mode blocks temple swipes/taps and completes full bridge + starfield navigation purely via gaze dwell confirm', () => {
  const previousOrientation = globalThis.AbsoluteOrientationSensor;
  const previousWx = globalThis.wx;
  const sensors = [];
  globalThis.AbsoluteOrientationSensor = class extends FakeOrientationSensor {
    constructor(opts) {
      super(opts);
      sensors.push(this);
    }
  };
  globalThis.wx = {
    createCanvasContext: () => createFakeCanvasContext(),
  };

  try {
    const page = createPage('bridge-left', 'gaze');
    page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
    page.persist = () => true;
    page.showToast = () => {};
    page.renderAll();

    assert.equal(page.syncControlModeRuntime(), true);
    assert.equal(sensors.length, 1);
    sensors[0].emit('reading');
    assert.equal(page.data.gazeActive, true);
    assert.equal(page.data.isGazeControl, true);
    assert.equal(page.data.showGazeCanvas, true);
    assert.equal(page.data.controlPrefix, '视线');

    // Temple swipe up/down and Enter must NOT move focus or trigger actions while gaze is active
    const beforeScreen = page.data.screen;
    const keyEvent = (code) => ({ code, preventDefault() {} });
    page.onKeyDown(keyEvent('ArrowDown'));
    page.onKeyUp(keyEvent('ArrowDown'));
    page.onKeyDown(keyEvent('Enter'));
    page.onKeyUp(keyEvent('Enter'));
    assert.equal(page.data.screen, beforeScreen);
    assert.equal(page._singleTapTimer, null);

    // Pure gaze dwell confirmation switches bridge panes (with horizontal slide) and stays there without head tilt!
    page.handleGazeConfirm('bridge-tab-bridge-center');
    assert.equal(page.data.screen, 'bridge-center');
    assert.equal(page.data.bridgeTrackX, -456);

    // Pure gaze enters starfield, switches to outer sector, opens planet, and goes back
    page.handleGazeConfirm('bridge-center-starfield');
    assert.equal(page.data.screen, 'starfield');
    page.handleGazeConfirm('starfield-sector-1');
    assert.equal(page.data.starfieldSector, 1);
    assert.equal(page.data.starfieldTrackX, -456);
    page.handleGazeConfirm('star-planet-heavy-wall-fortress');
    assert.equal(page.data.screen, 'planet');
    assert.equal(page.data.selectedPlanetId, 'heavy-wall-fortress');
    page.handleGazeConfirm('planet-back');
    assert.equal(page.data.screen, 'starfield');
    page.handleGazeConfirm('starfield-back');
    assert.equal(page.data.screen, 'bridge-center');
    page.handleGazeConfirm('bridge-tab-menu');
    assert.equal(page.data.screen, 'menu');

    // Clean stop on hide
    page.stopClock = () => {};
    page.onHide();
    assert.equal(sensors[0].stopped, 1);
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.wx = previousWx;
  }
});

test('exit game saves immediately and closes without a confirmation step', () => {
  const page = createPage('menu', 'temple');
  let saves = 0;
  let closes = 0;
  page.persist = () => {
    saves += 1;
    return true;
  };
  const previousWindow = globalThis.window;
  globalThis.window = {
    close() {
      closes += 1;
    },
  };

  try {
    page.requestExit();
  } finally {
    globalThis.window = previousWindow;
  }

  assert.equal(saves, 1);
  assert.equal(closes, 1);
});

test('page hide and unload flush the current save and autosave runs every 60s', () => {
  const page = createPage('bridge-left', 'temple');
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  let saves = 0;
  page.persist = () => {
    saves += 1;
    return true;
  };
  page.stopClock = () => {};
  page.cancelPendingTempleTap = () => {};
  page.clearToastTimer = () => {};
  page.clearBattleTimer = () => {};

  page.onHide();
  page.onUnload();
  assert.equal(saves, 2);

  const callbacks = [];
  const previousSetInterval = globalThis.setInterval;
  const previousClearInterval = globalThis.clearInterval;
  globalThis.setInterval = (callback, delay) => {
    callbacks.push({ callback, delay });
    return callbacks.length;
  };
  globalThis.clearInterval = () => {};

  try {
    page.startClock();
    const autosave = callbacks.find((item) => item.delay === 60000);
    assert.ok(autosave);
    autosave.callback();
    assert.equal(saves, 3);
  } finally {
    globalThis.setInterval = previousSetInterval;
    globalThis.clearInterval = previousClearInterval;
  }
});

test('returnColony first tap immediately triggers renderAll and expedition supports 1-9 remaining ships', () => {
  const page = createPage('planet', 'temple');
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  page._game.planets['moon-mirror-port'].owner = 'player';
  page.data.selectedPlanetId = 'moon-mirror-port';
  page.persist = () => true;
  page.showToast = () => {};

  const beforeRender = page.renderCount || 0;
  page.returnColony();
  assert.equal(page.data.returnArmed, true);
  assert.equal(page.renderCount, beforeRender + 1);

  // Expedition with 6 available ships allows full 6-ship launch
  page._game.planets['moon-mirror-port'].owner = 'starCore';
  page._game.resources.ships = 6;
  page.prepareExpeditionForId('moon-mirror-port');
  assert.equal(page.data.screen, 'expedition');
  assert.equal(page.data.investment, 6);
  page.confirmExpedition();
  assert.equal(page.data.screen, 'travel');
  assert.equal(page._game.fleet.expedition.investment, 6);
  page.stopCutscene();
});

test('Page renders lightweight gazeCanvas overlay and battle is non-skippable on back', () => {
  assert.match(ink, /<canvas[^>]+id="gazeCanvas"/);
  assert.match(ink, /class="bridge-track"/);
  assert.match(ink, /class="starfield-track"/);
  assert.match(ink, /class="battle-cg"/);
  assert.doesNotMatch(ink, /跳过 CG/);

  const page = createPage('battle', 'temple');
  page.goBack();
  assert.equal(page.data.screen, 'battle');
});

test('ready planet output is harvested automatically and mail options execute on first activation', () => {
  const page = createPage('bridge-left', 'temple');
  const now = Date.now();
  page._game = Game.startGame(page._game, 'tide-3', now).state;
  const before = page._game.resources.energy;
  const harvested = page.autoHarvest(now);
  assert.equal(harvested.ok, true);
  assert.ok(page._game.resources.energy > before);

  const mail = page._game.pendingEvents[0];
  page.openMailEvent(page.datasetEvent({ eventId: mail.id }));
  assert.equal(page.data.screen, 'mail-detail');
  assert.equal(page.resolveFocus().target.id, 'mail-option-0');

  page.persist = () => true;
  page.showToast = () => {};
  page.selectMailOption(page.datasetEvent({ optionIndex: 0 }));
  assert.equal(page.data.screen, 'mail');
  assert.equal(page._game.pendingEvents.some((e) => e.id === mail.id), false);
});

test('Page key handlers in temple mode prevent GlobalHook + Enter / bindtap double triggers', async () => {
  const page = createPage('bridge-left', 'temple');
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  page.persist = () => true;
  page.showToast = () => {};
  page.resolveFocus('bridge-left');
  assert.equal(page._focusTargetId, 'bridge-left-mail');

  const keyEvent = (code) => ({ code, preventDefault() {} });

  // GlobalHook + delayed Enter enters mail list without double-entering mail detail
  page.onKeyDown(keyEvent('GlobalHook'));
  page.onKeyUp(keyEvent('GlobalHook'));
  await new Promise((resolve) => setTimeout(resolve, 120));
  page.onKeyDown(keyEvent('Enter'));
  page.goMail({ type: 'tap', currentTarget: { dataset: {} } });
  page.onKeyUp(keyEvent('Enter'));
  await new Promise((resolve) => setTimeout(resolve, DOUBLE_TAP_WINDOW_MS + 120));
  assert.equal(page.data.screen, 'mail');

  // Nod gesture never confirms
  assert.match(ink, /onHeadGesture\(/);
  let confirmed = 0;
  page.continueFromMenu = () => {
    confirmed += 1;
  };
  page.data.screen = 'menu';
  page.onHeadGesture({ gesture: 'nod', preventDefault() {} });
  assert.equal(confirmed, 0);
});

test('two Page-level temple taps merge into one double-click back action and cancel single tap', async () => {
  const page = createPage('opening', 'temple');
  let activations = 0;
  let backs = 0;
  page.activateFocusedTarget = () => {
    activations += 1;
  };
  page.goBack = () => {
    backs += 1;
  };

  const event = (code) => ({ code, preventDefault() {} });
  page.onKeyDown(event('Enter'));
  page.onKeyUp(event('Enter'));
  page.onKeyDown(event('Enter'));
  page.onKeyUp(event('Enter'));

  await new Promise((resolve) => setTimeout(resolve, DOUBLE_TAP_WINDOW_MS + 60));
  assert.equal(activations, 0);
  assert.equal(backs, 1);
});

test('Page integrates voice wakeup commands, mail TTS auto/manual reading, and instant stop on leave/hide', async () => {
  const page = createPage('bridge-left', 'temple');
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  page.persist = () => true;
  page.showToast = () => {};
  page.stopClock = () => {};
  page.cancelPendingTempleTap = () => {};

  const stopCalls = [];
  const immediateCalls = [];
  const longCalls = [];
  page._tts = {
    speaking: false,
    stopLongPlayback() {
      this.speaking = false;
      stopCalls.push('stopLong');
    },
    stopAll() {
      this.speaking = false;
      stopCalls.push('stopAll');
    },
    speakImmediate(priority, text, opts) {
      immediateCalls.push({ priority, text, opts });
      return { ok: true };
    },
    async speakInterruptible(text, opts) {
      this.speaking = true;
      longCalls.push({ text, opts });
      return { ok: true };
    },
    speakMaintenanceOverdue() {
      return { ok: true };
    },
  };
  let abortedListen = 0;
  page._voiceListen = {
    listening: false,
    start() { return true; },
    stop() {},
    abort() { abortedListen += 1; },
  };

  const wake = (text) => ({
    text,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  });

  // Voice navigation & starfield targeting
  const starEvent = wake('定位月镜');
  page.onVoiceWakeup(starEvent);
  assert.equal(starEvent.prevented, true);
  assert.equal(page.data.screen, 'starfield');
  assert.equal(page.data.starfieldSector, 0);
  assert.equal(page.data.focusedPlanetId, 'moon-mirror-port');

  // Mail detail in default 'critical' mode does NOT auto-read, but '朗读' triggers manual read
  const mail = page._game.pendingEvents[0];
  page.openMailEvent(page.datasetEvent({ eventId: mail.id }));
  assert.equal(page.data.screen, 'mail-detail');
  assert.equal(longCalls.length, 0);

  const readEvent = wake('朗读');
  page.onVoiceWakeup(readEvent);
  assert.equal(readEvent.prevented, true);
  assert.equal(longCalls.length, 1);

  // Voice semantic option selects option and stops narration immediately
  const optEvent = wake('接受护航');
  page.onVoiceWakeup(optEvent);
  assert.equal(optEvent.prevented, true);
  assert.equal(page.data.screen, 'mail');
  assert.ok(stopCalls.includes('stopLong'));
  assert.equal(page._game.pendingEvents.length, 0);

  // In 'full' mode, opening mail detail via voice '朗读邮件' from bridge only starts speakInterruptible ONCE
  page._game = Game.setTtsMode(page._game, 'full');
  page._game.pendingEvents = [mail];
  page.data.screen = 'bridge-left';
  const voiceReadFromBridge = wake('朗读邮件');
  page.onVoiceWakeup(voiceReadFromBridge);
  assert.equal(voiceReadFromBridge.prevented, true);
  assert.equal(page.data.screen, 'mail-detail');
  assert.equal(longCalls.length, 2, 'tts-read in full mode must not start speakInterruptible twice and self-interrupt');
  assert.equal(longCalls[1].opts.manual, false);

  page.onHide();
  assert.ok(stopCalls.includes('stopAll'));
  assert.equal(abortedListen, 1);

  // Battle screen blocks voice '返回' and '跳过'
  page.data.screen = 'battle';
  const skipEvent = wake('跳过');
  page.onVoiceWakeup(skipEvent);
  assert.equal(skipEvent.prevented, false);
  assert.equal(page.data.screen, 'battle');
});

test('expedition defeat result exits cleanly via finishResult without infinite recursion or getting stuck', () => {
  const page = createPage('expedition', 'temple');
  const now = Date.now();
  page._game = Game.startGame(page._game, 'tide-3', now).state;
  page.persist = () => true;
  page.showToast = () => {};
  page.stopCutscene = () => {};
  page.syncCutsceneRuntime = () => {};

  // Launch undersized expedition that guarantees defeat
  const launched = Game.startExpedition(page._game, 'moon-mirror-port', 10, now);
  assert.equal(launched.ok, true);
  const arrived = Game.reconcileState(launched.state, now + 10_000);
  assert.equal(arrived.arrived, true);
  assert.equal(arrived.state.lastBattleResult.won, false);

  page._game = arrived.state;
  page._selectedResult = page._game.lastBattleResult;
  page.openResult();
  assert.equal(page.data.screen, 'result');
  assert.equal(page.data.resultData.wonLabel, '远征失败');

  // Exiting via finishResult must cleanly transition to bridge-center without stack overflow
  page.finishResult();
  assert.equal(page.data.screen, 'bridge-center');
  assert.equal(page._game.lastBattleResult, null);
  assert.equal(page._selectedResult, null);
  assert.equal(page._resumeScreen, 'bridge-center');

  // Exiting via goBridgeZone directly from result also works cleanly without recursion
  page._game.lastBattleResult = arrived.state.lastBattleResult;
  page._selectedResult = arrived.state.lastBattleResult;
  page.data.screen = 'result';
  page.goBridgeZone('bridge-left');
  assert.equal(page.data.screen, 'bridge-left');
  assert.equal(page._game.lastBattleResult, null);
});

test('forced colonization plays colonization CG, transitions to result, and bridge-left omits redundant voice button while build is repeatable', () => {
  const page = createPage('bridge-left', 'gaze');
  const now = Date.now();
  page._game = Game.startGame(page._game, 'tide-3', now).state;
  page.persist = () => true;
  page.showToast = () => {};
  page.stopCutscene = () => {};
  page.syncCutsceneRuntime = () => {};
  page.renderAll();

  // Bridge-left must NOT have redundant bridge-voice-listen target and top tabs are enlarged (>= 34px tall)
  const leftFocusIds = page.getFocusTargets().map((t) => t.id);
  assert.equal(leftFocusIds.includes('bridge-voice-listen'), false);
  const leftGaze = page.getCurrentGazeTargets();
  const tab = leftGaze.find((t) => t.id === 'bridge-tab-bridge-center');
  assert.ok(tab && tab.height >= 34, 'bridge top tabs must be enlarged for comfortable gaze dwell');

  // Bridge-right build button is repeatable for continuous gaze building
  page.data.screen = 'bridge-right';
  page.invalidateGazeTargets();
  const rightGaze = page.getCurrentGazeTargets();
  const buildTarget = rightGaze.find((t) => t.id === 'bridge-right-build');
  assert.equal(buildTarget?.repeatable, true);

  // Forced colonization with 10 < 40 ships is allowed immediately on first enter and triggers colonize CG
  page.data.selectedPlanetId = 'red-sand-9';
  page.data.colonizeCanStart = false; // simulate stale value from planet screen
  page.openColonize();
  assert.equal(page.data.screen, 'colonize');
  assert.equal(page.data.colonizeCanStart, true);
  assert.equal(page.data.colonizeConfirmLabel, '强行殖民');
  assert.equal(page.getFocusTargets().some((t) => t.id === 'colonize-confirm'), true);
  assert.equal(page.getCurrentGazeTargets().find((t) => t.id === 'colonize-confirm')?.disabled, false);

  page.confirmColonize();
  assert.equal(page.data.screen, 'battle');
  assert.equal(page.data.battleKind, 'colonize');
  page.openResult();
  assert.equal(page.data.screen, 'result');
  assert.equal(page.data.resultData.headerTitle, '殖民结算');
  assert.equal(page.data.resultData.wonLabel, '殖民失败');

  page.finishResult();
  assert.equal(page.data.screen, 'planet');
  assert.equal(page.data.selectedPlanetId, 'red-sand-9');
  page.clearBattleTimer();
});

