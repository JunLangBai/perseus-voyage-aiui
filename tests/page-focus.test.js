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
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    clearRect() {},
    fillRect() {},
    beginPath() {},
    closePath() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    setLineDash() {},
    stroke() {},
    fill() {},
    fillText() {},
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
    renderAll(now = Date.now(), extraPatch = null) {
      this.renderCount = (this.renderCount || 0) + 1;
      return pageDefinition.renderAll.call(this, now, extraPatch);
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
    const page = createPage('bridge-hub', 'temple');
    page.enableWorldAwareness = () => { awarenessCalls += 1; };
    page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
    page.persist = () => true;
    page.showToast = () => {};
    page.renderAll();

    assert.equal(page.syncControlModeRuntime(), false);
    assert.equal(sensorConstructed, 0, 'temple mode must NEVER start orientation or gyro sensors');
    assert.equal(awarenessCalls, 0, 'temple mode must NEVER call enableWorldAwareness');
    assert.equal(page.data.showGazeCanvas, false);
    assert.equal(page.data.isBridgeHub, true);

    // Pseudo-3D console exposes all 3 panels + system menu + secondary dock in temple focus list
    const hubIds = page.getFocusTargets().map((t) => t.id);
    assert.ok(hubIds.includes('bridge-hub-left'));
    assert.ok(hubIds.includes('bridge-hub-center'));
    assert.ok(hubIds.includes('bridge-hub-right'));
    assert.ok(hubIds.includes('bridge-hub-menu'));
    assert.ok(hubIds.includes('bridge-hub-secondary'));
    assert.equal(page._focusTargetId, 'bridge-hub-center');

    // Swipe up to bridge-hub-left and activate -> expands and locks into fixed bridge-left panel
    page.moveFocus(-1);
    assert.equal(page._focusTargetId, 'bridge-hub-left');
    page.activateFocusedTarget();
    assert.equal(page.data.screen, 'bridge-left');
    assert.equal(page.data.isBridge, true);
    assert.equal(page.data.showBridgeTabs, false);

    // Expanded fixed bridge-left exposes mail and dedicated "返回控制台" button
    const leftIds = page.getFocusTargets().map((t) => t.id);
    assert.ok(leftIds.includes('bridge-left-mail'));
    assert.ok(leftIds.includes('bridge-back-console'));

    // Activating "返回控制台" returns to the 3-panel pseudo-3D spatial console
    page._lastActionExecutedAt = 0;
    page.activateTargetById('bridge-back-console');
    assert.equal(page.data.screen, 'bridge-hub');
    assert.equal(page.data.isBridgeHub, true);

    // Expand bridge-center from console -> enter starfield -> dual-sector horizontal slide (0 -> -456px)
    page._lastActionExecutedAt = 0;
    page.activateTargetById('bridge-hub-center');
    assert.equal(page.data.screen, 'bridge-center');

    page.goStarfield();
    assert.equal(page.data.screen, 'starfield');
    assert.equal(page.data.starfieldSector, 0);
    assert.equal(page.data.starfieldTrackX, 0);

    page._lastActionExecutedAt = 0;
    page.activateTargetById('starfield-sector-1');
    assert.equal(page.data.starfieldSector, 1);
    assert.equal(page.data.starfieldTrackX, -456);

    // Return to bridge-center via starfield-back, then back to console via bridge-back-console
    page._lastActionExecutedAt = 0;
    page.activateTargetById('starfield-back');
    assert.equal(page.data.screen, 'bridge-center');
    page._lastActionExecutedAt = 0;
    page.activateTargetById('bridge-back-console');
    assert.equal(page.data.screen, 'bridge-hub');
    page.stopBridgeConsole();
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

    // Pure gaze dwell on "返回控制台" returns to 3-panel pseudo-3D console (hiding 2D gazeCanvas so only bridgeConsoleCanvas renders)
    page.handleGazeConfirm('bridge-back-console');
    assert.equal(page.data.screen, 'bridge-hub');
    assert.equal(page.data.showGazeCanvas, false);
    assert.equal(page.data.controlPrefix, '空间');

    // Pure gaze confirm on 3D console panel expands into fixed bridge-center
    page.handleConsoleConfirm('bridge-hub-center', { id: 'bridge-hub-center', kind: 'panel', zone: 'bridge-center' });
    assert.equal(page.data.screen, 'bridge-center');
    assert.equal(page.data.showGazeCanvas, true);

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
    page.handleGazeConfirm('bridge-back-console');
    assert.equal(page.data.screen, 'bridge-hub');
    page.handleConsoleConfirm('bridge-hub-menu', { id: 'bridge-hub-menu', kind: 'dock', zone: 'menu' });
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

test('Page renders lightweight gazeCanvas & bridgeConsoleCanvas overlays and battle is non-skippable on back', () => {
  assert.match(ink, /<canvas[^>]+id="gazeCanvas"/);
  assert.match(ink, /<canvas[^>]+id="bridgeConsoleCanvas"/);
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

  // Bridge-left must NOT have redundant bridge-voice-listen target and exposes full-width "返回控制台" gaze button
  const leftFocusIds = page.getFocusTargets().map((t) => t.id);
  assert.equal(leftFocusIds.includes('bridge-voice-listen'), false);
  const leftGaze = page.getCurrentGazeTargets();
  const backBtn = leftGaze.find((t) => t.id === 'bridge-back-console');
  assert.ok(backBtn && backBtn.height >= 40 && backBtn.width >= 440, 'bridge panels must expose full-width 返回控制台 gaze button');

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

test('Page centers reticle on module entry, restores console spatial pose on return, and batches setData cleanly', () => {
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

  const axisQuat = (axis, deg) => {
    const half = (deg * Math.PI) / 360;
    const len = Math.hypot(...axis);
    const s = Math.sin(half) / len;
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
  };
  const mulQuat = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const poseQuat = (yawDeg, pitchDeg) => mulQuat(axisQuat([0, 1, 0], -yawDeg), axisQuat([1, 0, 0], pitchDeg));

  try {
    const page = createPage('menu', 'gaze');
    page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
    page.persist = () => true;
    page.showToast = () => {};
    page.renderAll();

    let setDataCalls = 0;
    const origSetData = page.setData.bind(page);
    page.setData = (patch, cb) => {
      setDataCalls += 1;
      return origSetData(patch, cb);
    };

    assert.equal(page.syncControlModeRuntime(), true);
    const sensor = sensors[0];
    sensor.quaternion = poseQuat(0, 0);
    sensor.emit('reading');

    // Enter bridge-hub for the first time -> single atomic setData & centered hub anchor
    setDataCalls = 0;
    page.continueFromMenu();
    assert.equal(page.data.screen, 'bridge-hub');
    assert.equal(setDataCalls, 1, 'entering bridge-hub must batch into a single setData call');
    assert.ok(Math.abs(page._bridgeConsole.camYaw) < 0.01);
    assert.ok(Math.abs(page._bridgeConsole.camPitch) < 0.01);

    // Idle 1-second clock tick on bridge-hub must NOT spam setData when no resource harvest occurred
    setDataCalls = 0;
    page.refreshFromClock();
    assert.equal(setDataCalls, 0, 'idle countdown tick on bridge-hub must avoid WXML setData');

    // Look top-left at System Menu (-17° yaw, +10° pitch), then enter menu
    sensor.quaternion = poseQuat(-17, 10);
    sensor.emit('reading');
    setDataCalls = 0;
    page.handleConsoleConfirm('bridge-hub-menu', { id: 'bridge-hub-menu', kind: 'dock', zone: 'menu' });
    assert.equal(page.data.screen, 'menu');
    assert.equal(setDataCalls, 1, 'entering menu module must batch into a single setData call');
    assert.equal(page._gaze.x, 240, 'reticle must center horizontally on module entry');
    assert.equal(page._gaze.y, 176, 'reticle must center vertically on module entry');

    // While inside Settings, user gaze drifts to original console's bottom-right (+18° yaw, -7° pitch)
    sensor.quaternion = poseQuat(18, -7);
    sensor.emit('reading');

    // Return to bridge-hub: restores original hub spatial space -> camera points at bottom-right!
    page.continueFromMenu();
    assert.equal(page.data.screen, 'bridge-hub');
    assert.ok(page._bridgeConsole.camYaw > 0.28, `expected restored console camYaw > 0.28 (right), got ${page._bridgeConsole.camYaw}`);
    assert.ok(page._bridgeConsole.camPitch < -0.10, `expected restored console camPitch < -0.10 (down), got ${page._bridgeConsole.camPitch}`);

    // Deep module nesting (bridge-hub -> bridge-left -> mail -> bridge-left -> bridge-hub) keeps original hub anchor
    page.goBridgeZone('bridge-left');
    assert.equal(page._gaze.x, 240);
    assert.equal(page._gaze.y, 176);
    page.goMail();
    assert.equal(page._gaze.x, 240);
    assert.equal(page._gaze.y, 176);
    sensor.quaternion = poseQuat(-15, -6); // head now pointing at original console's bottom-left
    sensor.emit('reading');
    page.goBridgeZone('bridge-left');
    assert.equal(page._gaze.x, 240);
    assert.equal(page._gaze.y, 176);
    page.goBridgeConsole('bridge-left');
    assert.equal(page.data.screen, 'bridge-hub');
    assert.ok(page._bridgeConsole.camYaw < -0.22, 'returning after deep nesting must still restore original hub anchor');
    assert.ok(page._bridgeConsole.camPitch < -0.08);

    page.stopClock = () => {};
    page.onHide();
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.wx = previousWx;
  }
});

