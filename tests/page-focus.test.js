import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as Game from '../game/engine.js';
import {
  createTempleInputState,
  DOUBLE_TAP_WINDOW_MS,
  TEMP_TEMPLE_TIMEOUT_MS,
} from '../interaction/temple.js';
import { buildPageViewModel } from '../ui/view-model.js';

const projectRoot = path.resolve(import.meta.dirname, '..');
const pageDirectory = path.join(projectRoot, 'pages', 'index');
const ink = readFileSync(path.join(pageDirectory, 'index.ink'), 'utf8');
const rawSetup = ink.match(/<script setup>\s*([\s\S]*?)\s*<\/script>/)?.[1];
assert.ok(rawSetup, 'Page <script setup> must exist');
const setup = rawSetup
  .replace(
    /import\s+wx\s+from\s+['"]wx['"];?/,
    'const wx = new Proxy({}, { get(_, prop) { return globalThis.wx?.[prop]; } });',
  )
  .replace(
    /import\s+\*\s+as\s+SpeechApi\s+from\s+['"]speech['"];?/,
    'const SpeechApi = new Proxy({}, { get(_, prop) { return globalThis.__mockSpeechModule?.[prop] ?? globalThis[prop]; } });',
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
  assert.ok(ids.includes('menu-voice-commands'));
  assert.ok(ids.includes('menu-colony-upkeep'));
  assert.ok(ids.includes('menu-tutorial'));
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

test('GAZE NAVIGATION: active gaze mode completes full bridge + starfield navigation purely via gaze dwell confirm and cleans up sensors on hide', () => {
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

test('Page batches screen transitions into single setData, skips idle hub clock setData, and keeps continuous gaze pose', () => {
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

    // Enter bridge-hub -> single atomic setData and 0.5s gaze transition delay
    setDataCalls = 0;
    page.continueFromMenu();
    assert.equal(page.data.screen, 'bridge-hub');
    assert.equal(setDataCalls, 1, 'entering bridge-hub must batch into a single setData call');
    assert.ok(page._bridgeConsole.transitionBlockedUntil > 0, 'entering main bridge console must arm 0.5s gaze delay');

    // Idle 1-second clock tick on bridge-hub must NOT spam WXML setData when no resource harvest occurred
    setDataCalls = 0;
    page.refreshFromClock();
    assert.equal(setDataCalls, 0, 'idle countdown tick on bridge-hub must avoid WXML setData');

    // Look top-left (-17° yaw, +10° pitch), enter menu -> single setData, continuous pose preserved, cursor snapped + 0.5s delay
    sensor.quaternion = poseQuat(-17, 10);
    sensor.emit('reading');
    setDataCalls = 0;
    page.handleConsoleConfirm('bridge-hub-menu', { id: 'bridge-hub-menu', kind: 'dock', zone: 'menu' });
    assert.equal(page.data.screen, 'menu');
    assert.equal(setDataCalls, 1, 'entering menu module must batch into a single setData call');
    assert.ok(page._gaze.yaw < -0.25 && page._gaze.pitch > 0.14, 'continuous gaze pose remains intact across module entry');
    assert.ok(page._gaze.transitionBlockedUntil > 0, 'leaving bridge-hub to another screen must arm 0.5s gaze delay');
    assert.ok(Math.abs(page._gaze.x - page._gaze.targetX) < 1 && Math.abs(page._gaze.y - page._gaze.targetY) < 1, 'leaving bridge-hub snaps reticle to live gaze without fly-in jump');

    // Move gaze to bottom-right (+18° yaw, -7° pitch) and return to bridge-hub -> reflects real-time pose + 0.5s delay
    sensor.quaternion = poseQuat(18, -7);
    sensor.emit('reading');
    setDataCalls = 0;
    page.continueFromMenu();
    assert.equal(page.data.screen, 'bridge-hub');
    assert.equal(setDataCalls, 1, 'returning to bridge-hub must batch into a single setData call');
    assert.ok(page._bridgeConsole.camYaw > 0.28);
    assert.ok(page._bridgeConsole.camPitch < -0.10);
    assert.ok(page._bridgeConsole.transitionBlockedUntil > 0, 'returning to bridge-hub must arm 0.5s gaze delay');

    // Trade screen offers are repeatable and return false when resources are insufficient
    page.goTrade();
    const tradeTargets = page.getCurrentGazeTargets().filter((t) => t.id.startsWith('trade-offer-'));
    assert.ok(tradeTargets.length > 0 && tradeTargets.every((t) => t.repeatable === true));
    page._game.resources.energy = 0;
    page._game.resources.population = 0;
    page._game.resources.alloy = 0;
    assert.equal(page.tradeOffer(page.datasetEvent({ offerId: Game.TRADE_OFFERS[0].id })), false);

    page.stopClock = () => {};
    page.onHide();
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.wx = previousWx;
  }
});

test('opening tutorial plays 7 single-PNG slides with interruptible secretary TTS, lets users choose control mode on slide 2, and system menu exposes paginated voice command list', () => {
  // Legacy started save without tutorialCompleted migrates to tutorialCompleted = true
  const legacyStarted = Game.startGame(Game.createDefaultState(Date.now()), 'tide-3', Date.now()).state;
  delete legacyStarted.tutorialCompleted;
  const migrated = Game.normalizeState(legacyStarted, Date.now());
  assert.equal(migrated.tutorialCompleted, true);
  assert.equal(migrated.settings.controlMode, 'temple', 'default app control mode must be temple');

  // Fresh save starts in default temple mode with tutorialCompleted = false
  const page = createPage('menu', 'temple');
  assert.equal(page._game.tutorialCompleted, false);
  assert.equal(page._game.settings.controlMode, 'temple');
  assert.equal(page.data.isTempleControl, true);
  assert.equal(page.data.menuControlLabel, '操控模式：镜腿操控');

  let saves = 0;
  const spoken = [];
  const toasts = [];
  let stopCount = 0;
  page.persist = () => {
    saves += 1;
    return true;
  };
  page.showToast = (msg) => {
    toasts.push(msg);
  };
  page._tts = {
    speaking: false,
    stopLongPlayback() {
      this.speaking = false;
      stopCount += 1;
    },
    stopAll() {
      this.speaking = false;
      stopCount += 1;
    },
    speakImmediate() { return { ok: true }; },
    async speakInterruptible(text, opts) {
      this.speaking = true;
      spoken.push({ text, opts });
      return { ok: true };
    },
  };

  // Start first-launch tutorial (fromMenu = false) in default temple mode
  page.openTutorial({ fromMenu: false });
  assert.equal(page.data.screen, 'tutorial');
  assert.equal(page.data.tutorialIndex, 0);
  assert.equal(page.data.tutorialTotal, 7);
  assert.equal(page.data.tutorialIsControlSlide, false);
  assert.equal(page.data.tutorialStageHeight, 260);
  assert.equal(page.data.tutorialSlide.image, '/assets/tutorial/slide-01.png');
  assert.equal(page._focusTargetId, 'tutorial-next');
  assert.equal(spoken.length, 1);
  assert.match(spoken[0].text, /英仙座/);

  // Advance to slide 2 (three operation modes) -> exposes interactive mode selection & focuses current mode
  page.nextTutorialSlide();
  assert.equal(page.data.tutorialIndex, 1);
  assert.equal(page.data.tutorialIsControlSlide, true);
  assert.equal(page.data.tutorialStageHeight, 210);
  assert.equal(page.data.tutorialSlide.image, '/assets/tutorial/slide-02.png');
  assert.equal(spoken.length, 2);
  assert.match(spoken[1].text, /默认镜腿操控/);
  assert.match(spoken[1].text, /系统菜单/);
  assert.ok(stopCount >= 2);
  assert.equal(page._focusTargetId, 'tutorial-mode-temple', 'entering slide 2 in temple mode must default focus to mode choice');

  const slide2FocusIds = page.getFocusTargets().map((t) => t.id);
  assert.deepEqual(slide2FocusIds, [
    'tutorial-mode-temple',
    'tutorial-mode-gaze',
    'tutorial-skip',
    'tutorial-next',
  ]);
  const slide2GazeBoxes = page.getCurrentGazeTargets();
  const boxTemple = slide2GazeBoxes.find((t) => t.id === 'tutorial-mode-temple');
  const boxGaze = slide2GazeBoxes.find((t) => t.id === 'tutorial-mode-gaze');
  const boxSkip = slide2GazeBoxes.find((t) => t.id === 'tutorial-skip');
  const boxNext = slide2GazeBoxes.find((t) => t.id === 'tutorial-next');
  assert.ok(boxTemple && boxGaze && boxSkip && boxNext);
  assert.ok(boxTemple.y + boxTemple.height < boxSkip.y, 'mode picker row must sit cleanly above bottom actions');
  assert.ok(boxTemple.x + boxTemple.width < boxGaze.x, 'temple and gaze choice buttons must sit side by side without overlap');

  // Confirming temple mode on slide 2 persists and moves focus to tutorial-next
  page.activateTargetById('tutorial-mode-temple');
  assert.equal(page._game.settings.controlMode, 'temple');
  assert.equal(page._focusTargetId, 'tutorial-next');
  assert.equal(saves, 1);

  // Switching to gaze mode right on slide 2 (with mock sensor) activates gaze control and updates labels
  const previousOrientation = globalThis.AbsoluteOrientationSensor;
  const previousWx = globalThis.wx;
  globalThis.AbsoluteOrientationSensor = FakeOrientationSensor;
  globalThis.wx = { createCanvasContext: () => createFakeCanvasContext() };
  try {
    page._lastActionExecutedAt = 0;
    page.activateTargetById('tutorial-mode-gaze');
    assert.equal(page._game.settings.controlMode, 'gaze');
    assert.equal(page.data.isGazeControl, true);
    assert.match(page.data.tutorialGazeLabel, /●/);
    assert.match(page.data.tutorialTempleLabel, /○/);
    assert.equal(saves, 2);

    // Voice command can also switch control mode right on slide 2
    assert.equal(page.executeVoiceText('镜腿操控'), true);
    assert.equal(page._game.settings.controlMode, 'temple');
    assert.equal(page.data.isTempleControl, true);
    assert.equal(saves, 3);

    // Switch back to gaze to exercise gaze dwell confirmation for remaining slides
    assert.equal(page.executeVoiceText('视线控制'), true);
    assert.equal(page._game.settings.controlMode, 'gaze');
    assert.equal(saves, 4);

    // Advance through all remaining slides to slide 7 (index 6) and finish -> marks tutorialCompleted and enters opening
    for (let idx = 2; idx < 7; idx += 1) {
      page.handleGazeConfirm('tutorial-next');
      assert.equal(page.data.tutorialIndex, idx);
      assert.equal(page.data.tutorialIsControlSlide, false);
      assert.equal(page.data.tutorialStageHeight, 260);
      assert.equal(page.data.tutorialSlide.image, `/assets/tutorial/slide-0${idx + 1}.png`);
    }
    assert.equal(page.data.tutorialIsLast, true);
    assert.equal(page.data.tutorialNextLabel, '开始远征');
    assert.match(spoken.at(-1).text, /一路顺风/);

    page.handleGazeConfirm('tutorial-next');
    assert.equal(page.data.screen, 'opening');
    assert.equal(page._game.tutorialCompleted, true);
    assert.equal(saves, 5);

    // Replaying tutorial from System Menu and skipping returns cleanly to menu and stops TTS
    page.goMenu();
    page.handleGazeConfirm('menu-tutorial');
    assert.equal(page.data.screen, 'tutorial');
    assert.equal(page.data.tutorialFromMenu, true);
    const stopsBeforeSkip = stopCount;
    page.handleGazeConfirm('tutorial-skip');
    assert.equal(page.data.screen, 'menu');
    assert.ok(stopCount > stopsBeforeSkip);

    // System Menu exposes 3-page Voice Commands reference list with wrap-around pagination
    page.handleGazeConfirm('menu-voice-commands');
    assert.equal(page.data.screen, 'voice-commands');
    assert.equal(page.data.voiceCommandPageIndex, 0);
    assert.equal(page.data.voiceCommandPageCount, 3);
    assert.equal(page.data.voiceCommandPage.items.length, 6);

    page.handleGazeConfirm('voice-help-next');
    assert.equal(page.data.voiceCommandPageIndex, 1);
    page.handleGazeConfirm('voice-help-next');
    assert.equal(page.data.voiceCommandPageIndex, 2);
    page.handleGazeConfirm('voice-help-next');
    assert.equal(page.data.voiceCommandPageIndex, 0);
    page.handleGazeConfirm('voice-help-prev');
    assert.equal(page.data.voiceCommandPageIndex, 2);

    // Voice command navigation back and forth works cleanly
    page.executeVoiceText('返回');
    assert.equal(page.data.screen, 'menu');
    page.executeVoiceText('查看语音指令列表');
    assert.equal(page.data.screen, 'voice-commands');
    page.handleGazeConfirm('voice-help-back');
    assert.equal(page.data.screen, 'menu');
    page.stopGazeMode();
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.wx = previousWx;
  }
});

test('onVoiceWakeup intercepts Rokid wake words to start listening and temple mode starts voice synchronously without breaking double-tap back', () => {
  const page = createPage('bridge-center', 'temple');
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  page.persist = () => true;
  const toasts = [];
  page.showToast = (msg) => toasts.push(msg);

  let stopNarrationCalls = 0;
  page._tts = {
    speaking: true,
    stopLongPlayback() {
      this.speaking = false;
      stopNarrationCalls += 1;
    },
    stopAll() {
      this.speaking = false;
    },
    speakImmediate() { return { ok: true }; },
  };

  let startCalls = 0;
  let stopCalls = 0;
  let abortCalls = 0;
  let supported = true;
  page._voiceListen = {
    listening: false,
    isSupported() { return supported; },
    isBusy() { return this.listening; },
    start() {
      startCalls += 1;
      this.listening = true;
      return true;
    },
    stop() {
      stopCalls += 1;
      this.listening = false;
    },
    abort() {
      abortCalls += 1;
      this.listening = false;
    },
  };

  const makeWakeEvent = (keyword) => ({
    keyword,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  });

  // Saying "乐奇" intercepts host default assistant, stops TTS, and immediately starts listening
  const wakeLeqi = makeWakeEvent('乐奇');
  page.onVoiceWakeup(wakeLeqi);
  assert.equal(wakeLeqi.prevented, true);
  assert.equal(startCalls, 1);
  assert.equal(stopNarrationCalls, 1);
  assert.equal(page._voiceListen.listening, true);

  // Repeating wakeup ("Hi Rokid" / "clickAiAssist") while already listening must NOT toggle listening off
  const wakeAgain = makeWakeEvent('clickAiAssist');
  page.onVoiceWakeup(wakeAgain);
  assert.equal(wakeAgain.prevented, true);
  assert.equal(startCalls, 1);
  assert.equal(stopCalls, 0);
  assert.equal(page._voiceListen.listening, true);

  // Stop listening so we can test unsupported wakeup & battle protection
  page._voiceListen.abort();
  assert.equal(abortCalls, 1);

  // If no speech recognition API is supported at all, wakeup must NOT hijack host default action
  supported = false;
  const wakeUnsupported = makeWakeEvent('Hi Rokid');
  page.onVoiceWakeup(wakeUnsupported);
  assert.equal(wakeUnsupported.prevented, false);
  assert.equal(startCalls, 1);

  // During battle cutscene, wakeup must NOT interrupt
  supported = true;
  page.data.screen = 'battle';
  const wakeBattle = makeWakeEvent('乐奇');
  page.onVoiceWakeup(wakeBattle);
  assert.equal(wakeBattle.prevented, false);
  assert.equal(startCalls, 1);

  // Temple mode single-tap while focused on bridge-voice-listen runs synchronously inside onKeyDown (no 360ms setTimeout)
  page.data.screen = 'bridge-center';
  page._focusTargetId = 'bridge-voice-listen';
  page._templeInputState = createTempleInputState();
  const keyEvent = (code) => ({ code, preventDefault() {} });
  page.onKeyDown(keyEvent('Enter'));
  assert.equal(page._singleTapTimer, null, 'voice button single-tap must bypass setTimeout to preserve user-gesture gate');
  assert.equal(startCalls, 2);
  assert.equal(page._voiceListen.listening, true);
  page.onKeyUp(keyEvent('Enter'));

  // A second temple tap within DOUBLE_TAP_WINDOW_MS still acts as double-tap back and aborts active listening cleanly
  page.onKeyDown(keyEvent('Enter'));
  assert.equal(abortCalls, 2);
  assert.equal(page._voiceListen.listening, false);
  assert.equal(page.data.screen, 'bridge-hub');
  page.stopBridgeConsole();
});

test('double-tap temple and all back key variants preventDefault strictly on onKeyUp (never onKeyDown), act as back button, and never exit the app', () => {
  const page = createPage('planet', 'temple');
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  page.data.selectedPlanetId = 'tide-3';
  page.persist = () => true;
  const toasts = [];
  page.showToast = (msg) => toasts.push(msg);

  let windowCloseCalls = 0;
  const previousWindow = globalThis.window;
  globalThis.window = {
    close() {
      windowCloseCalls += 1;
    },
  };

  const makeKey = (props) => ({
    ...props,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  });

  try {
    // 1. planet -> Backspace (down + up) -> starfield; per AIUI events.md only onKeyUp calls preventDefault()
    const bsDown = makeKey({ code: 'Backspace', key: 'Backspace' });
    const bsUp = makeKey({ code: 'Backspace', key: 'Backspace' });
    page.onKeyDown(bsDown);
    page.onKeyUp(bsUp);
    assert.equal(bsDown.prevented, false, 'onKeyDown must not call preventDefault');
    assert.equal(bsUp.prevented, true, 'onKeyUp Backspace MUST call preventDefault to stop host app exit');
    assert.equal(page.data.screen, 'starfield');
    assert.equal(windowCloseCalls, 0);

    // 2. starfield -> GlobalHook.Backspace (up-only) -> bridge-center
    page._templeInputState = createTempleInputState();
    const ghBackUp = makeKey({ code: 'GlobalHook.Backspace' });
    page.onKeyUp(ghBackUp);
    assert.equal(ghBackUp.prevented, true);
    assert.equal(page.data.screen, 'bridge-center');

    // 3. bridge-center -> GoBack -> bridge-hub
    page._templeInputState = createTempleInputState();
    const goBackUp = makeKey({ code: 'GoBack' });
    page.onKeyUp(goBackUp);
    assert.equal(goBackUp.prevented, true);
    assert.equal(page.data.screen, 'bridge-hub');

    // 4. bridge-hub -> keyCode 4 (Android KEYCODE_BACK) -> menu
    page._templeInputState = createTempleInputState();
    const androidBackUp = makeKey({ keyCode: 4 });
    page.onKeyUp(androidBackUp);
    assert.equal(androidBackUp.prevented, true);
    assert.equal(page.data.screen, 'menu');

    // 5. On menu: Backspace calls preventDefault on onKeyUp only, stays on menu, shows exit guidance toast
    page._templeInputState = createTempleInputState();
    const menuDown = makeKey({ code: 'Backspace' });
    const menuUp = makeKey({ code: 'Backspace' });
    page.onKeyDown(menuDown);
    page.onKeyUp(menuUp);
    assert.equal(menuDown.prevented, false);
    assert.equal(menuUp.prevented, true);
    assert.equal(page.data.screen, 'menu');
    assert.equal(windowCloseCalls, 0);
    assert.ok(toasts.some((msg) => /退出游戏/.test(msg)));

    // 6. On tutorial slide 2: double-tap returns to slide 1; on slide 1 from menu: returns to menu
    page.openTutorial({ fromMenu: true });
    page.nextTutorialSlide();
    assert.equal(page.data.tutorialIndex, 1);
    page._templeInputState = createTempleInputState();
    const tutBack1 = makeKey({ code: 'Backspace' });
    page.onKeyUp(tutBack1);
    assert.equal(tutBack1.prevented, true);
    assert.equal(page.data.screen, 'tutorial');
    assert.equal(page.data.tutorialIndex, 0);
    page._templeInputState = createTempleInputState();
    const tutBack0 = makeKey({ code: 'Backspace' });
    page.onKeyUp(tutBack0);
    assert.equal(tutBack0.prevented, true);
    assert.equal(page.data.screen, 'menu');
    assert.equal(windowCloseCalls, 0);
    page.stopBridgeConsole();
  } finally {
    globalThis.window = previousWindow;
  }
});

test('temple horizontal swipes work, preventDefault runs on onKeyUp only, warm-up gaze allows temple, and bridge-hub bindtap fallback works', () => {
  const page = createPage('opening', 'temple');
  page.persist = () => true;
  const toasts = [];
  page.showToast = (msg) => toasts.push(msg);

  const keyEv = (props) => ({
    ...props,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  });

  // Horizontal swipe (ArrowRight / ArrowLeft) moves focus just like ArrowDown / ArrowUp
  assert.equal(page._focusTargetId, 'opening-tide-3');
  const rightDown = keyEv({ code: 'ArrowRight' });
  const rightUp = keyEv({ code: 'ArrowRight' });
  page.onKeyDown(rightDown);
  page.onKeyUp(rightUp);
  assert.equal(rightDown.prevented, false);
  assert.equal(rightUp.prevented, true);
  assert.equal(page._focusTargetId, 'opening-red-sand-9');

  // Native bindtap right after a directional swipe is NOT suppressed
  assert.equal(page.shouldIgnoreNativeTap({ type: 'tap' }), false);

  // Bridge-hub canvas native bindtap activates focused station when no Enter key preceded it
  page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
  page.goBridgeConsole();
  try {
    page._lastTempleTapKeyAt = 0;
    page._lastActionExecutedAt = 0;
    assert.equal(page.data.screen, 'bridge-hub');
    assert.equal(page._focusTargetId, 'bridge-hub-center');
    page.handleBridgeConsoleTap({ type: 'tap' });
    assert.equal(page.data.screen, 'bridge-center');
    assert.equal(page.data.resPopulation, String(page._game.resources.population));
    assert.equal(page.data.resShips, String(Game.getAvailableShips(page._game)));
  } finally {
    page.stopBridgeConsole();
  }

  // Duplicate ArrowRight / ArrowDown within coalesce window moves focus strictly ONCE
  page.data.screen = 'opening';
  page._focusContextKey = '';
  page._focusTargetId = 'opening-tide-3';
  page._templeInputState = createTempleInputState();
  page.onKeyDown(keyEv({ code: 'ArrowDown' }));
  page.onKeyUp(keyEv({ code: 'ArrowDown' }));
  page.onKeyDown(keyEv({ code: 'ArrowDown' }));
  page.onKeyUp(keyEv({ code: 'ArrowDown' }));
  assert.equal(page._focusTargetId, 'opening-red-sand-9', 'duplicate single-swipe signal must only move focus once');

  // In Gaze Mode during sensor warm-up (!gazeActive), temple swipes work and switch into temporary temple mode
  const warmupPage = createPage('opening', 'gaze');
  warmupPage.showToast = () => {};
  warmupPage.data.gazeStarting = true;
  warmupPage.data.gazeActive = false;
  warmupPage.data.gazeFallback = false;
  assert.equal(warmupPage._focusTargetId, 'opening-tide-3');
  warmupPage.onKeyDown(keyEv({ code: 'ArrowDown' }));
  warmupPage.onKeyUp(keyEv({ code: 'ArrowDown' }));
  assert.equal(warmupPage._focusTargetId, 'opening-red-sand-9');
  assert.equal(warmupPage.data.tempTempleActive, true);
  warmupPage.clearTempTempleTimer();

  // In active Gaze Mode: touching temple with ArrowDown switches to temporary temple mode, moves focus, prompts user,
  // and double-tap Enter still returns to menu cleanly
  const gazePage = createPage('opening', 'gaze');
  const gazeToasts = [];
  gazePage.showToast = (msg) => gazeToasts.push(msg);
  gazePage.data.gazeActive = true;
  gazePage.data.gazeFallback = false;

  const gazeSwipeDown = keyEv({ code: 'ArrowDown' });
  const gazeSwipeUp = keyEv({ code: 'ArrowDown' });
  gazePage.onKeyDown(gazeSwipeDown);
  gazePage.onKeyUp(gazeSwipeUp);
  assert.equal(gazeSwipeDown.prevented, false);
  assert.equal(gazeSwipeUp.prevented, true);
  assert.equal(gazePage.data.screen, 'opening');
  assert.equal(gazePage.data.tempTempleActive, true);
  assert.equal(gazePage.data.isGazeControl, false);
  assert.equal(gazePage.data.isTempleControl, true);
  assert.equal(gazePage._focusTargetId, 'opening-red-sand-9');
  assert.ok(gazeToasts.some((msg) => /短暂切换.*镜腿/.test(msg)));

  // Two Enter taps within window return to menu
  gazePage.onKeyDown(keyEv({ code: 'Enter' }));
  gazePage.onKeyUp(keyEv({ code: 'Enter' }));
  gazePage.onKeyDown(keyEv({ code: 'Enter' }));
  gazePage.onKeyUp(keyEv({ code: 'Enter' }));
  assert.equal(gazePage.data.screen, 'menu');
  gazePage.clearTempTempleTimer();
});

test('gaze mode temporarily switches to temple on temple touch (GlobalHook/tap/swipe), prompts every switch, resets 30s idle timer on activity, and auto-restores visual focus mode', () => {
  const previousOrientation = globalThis.AbsoluteOrientationSensor;
  const previousWx = globalThis.wx;
  const previousSetTimeout = globalThis.setTimeout;
  const previousClearTimeout = globalThis.clearTimeout;
  const sensors = [];
  const scheduledTimers = [];
  let nextTimerId = 1;

  globalThis.AbsoluteOrientationSensor = class extends FakeOrientationSensor {
    constructor(opts) {
      super(opts);
      sensors.push(this);
    }
  };
  globalThis.wx = {
    createCanvasContext: () => createFakeCanvasContext(),
  };
  globalThis.setTimeout = (callback, delay) => {
    const entry = { id: nextTimerId++, callback, delay, cleared: false };
    scheduledTimers.push(entry);
    return entry.id;
  };
  globalThis.clearTimeout = (id) => {
    const match = scheduledTimers.find((item) => item.id === id);
    if (match) match.cleared = true;
  };

  const keyEv = (code) => ({ code, preventDefault() {} });
  const latestTempTimer = () => [...scheduledTimers]
    .reverse()
    .find((item) => !item.cleared && item.delay === TEMP_TEMPLE_TIMEOUT_MS);

  try {
    const page = createPage('bridge-left', 'gaze');
    page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
    page.persist = () => true;
    const toasts = [];
    page.showToast = (msg) => toasts.push(msg);
    page.renderAll();

    assert.equal(page.syncControlModeRuntime(), true);
    assert.equal(sensors.length, 1);
    sensors[0].emit('reading');
    assert.equal(page.data.isGazeControl, true);
    assert.equal(page.data.showGazeCanvas, true);
    assert.equal(page.data.tempTempleActive, false);

    // 1. Raw temple touch (GlobalHook) while in gaze mode immediately enters temporary temple mode & prompts user
    page.data.gazeFocusId = 'bridge-back-console';
    page.onKeyDown(keyEv('GlobalHook'));
    page.onKeyUp(keyEv('GlobalHook'));
    assert.equal(page.data.tempTempleActive, true);
    assert.equal(page.data.isGazeControl, false);
    assert.equal(page.data.isTempleControl, true);
    assert.equal(page.data.showGazeCanvas, false);
    assert.equal(page.data.controlPrefix, '临镜');
    assert.equal(page._focusTargetId, 'bridge-back-console', 'temporary temple focus should seed from current gaze focus');
    assert.equal(page._game.settings.controlMode, 'gaze', 'temporary switch must preserve persisted gaze mode setting');
    assert.equal(sensors[0].stopped, 1, 'entering temporary temple mode must stop gaze sensor');
    assert.equal(toasts.length, 1);
    assert.match(toasts[0], /短暂切换/);
    assert.match(toasts[0], /30秒/);

    // Trailing Enter from the same GlobalHook touch (within wake suppression window) must NOT accidentally activate the button
    page.onKeyDown(keyEv('Enter'));
    page.onKeyUp(keyEv('Enter'));
    assert.equal(page.data.screen, 'bridge-left');
    assert.equal(page._singleTapTimer, null);

    // Subsequent temple swipe moves focus and resets the 30s inactivity timer without spamming the switch toast
    const timerBeforeSwipe = latestTempTimer();
    assert.ok(timerBeforeSwipe, '30s restore timer must be armed');
    page.onKeyDown(keyEv('ArrowDown'));
    page.onKeyUp(keyEv('ArrowDown'));
    assert.equal(page._focusTargetId, 'bridge-left-mail');
    assert.equal(timerBeforeSwipe.cleared, true, 'temple activity must reset the previous 30s timer');
    const timerAfterSwipe = latestTempTimer();
    assert.ok(timerAfterSwipe && timerAfterSwipe.id !== timerBeforeSwipe.id);
    assert.equal(toasts.length, 1, 'activity inside temporary temple mode must not spam switch toast');

    // 2. When 30s of inactivity expires, visual focus mode is automatically restored and user is notified
    timerAfterSwipe.callback();
    assert.equal(page.data.tempTempleActive, false);
    assert.equal(page.data.isGazeControl, true);
    assert.equal(page.data.showGazeCanvas, true);
    assert.equal(sensors.length, 2, 'restoring visual focus mode must restart gaze sensor');
    sensors[1].emit('reading');
    assert.equal(page.data.gazeActive, true);
    assert.equal(toasts.length, 2);
    assert.match(toasts[1], /恢复视觉专注/);

    // 3. Touching the temple a SECOND time after restoration switches temporarily again and prompts AGAIN
    page.onKeyDown(keyEv('Enter'));
    page.onKeyUp(keyEv('Enter'));
    assert.equal(page.data.tempTempleActive, true);
    assert.equal(page.data.isGazeControl, false);
    assert.equal(page._singleTapTimer, null, 'waking single tap must switch mode safely without blind confirmation');
    assert.equal(toasts.length, 3, 'every temporary switch must prompt the user');
    assert.match(toasts[2], /短暂切换/);

    // 4. If 30s timer expires during a non-skippable battle cutscene, restoration defers cleanly until openResult()
    const timerBeforeBattle = latestTempTimer();
    assert.ok(timerBeforeBattle);
    page.data.screen = 'battle';
    timerBeforeBattle.callback();
    assert.equal(page.data.tempTempleActive, true, 'battle cutscene must not be interrupted mid-playback');
    assert.equal(page._pendingRestoreGazeAfterBattle, true);
    page._selectedResult = null;
    page.openResult();
    assert.equal(page.data.screen, 'result');
    assert.equal(page.data.tempTempleActive, false, 'leaving battle into result must apply deferred visual focus restore');
    assert.equal(page.data.isGazeControl, true);
    assert.equal(sensors.length, 3);
    sensors[2].emit('reading');
    assert.equal(toasts.length, 4);
    assert.match(toasts[3], /恢复视觉专注/);

    // 5. Explicit switch to permanent temple mode cancels 30s timer cleanly
    page.onKeyDown(keyEv('GlobalHook'));
    assert.equal(page.data.tempTempleActive, true);
    assert.equal(toasts.length, 5);
    const activeTimer = latestTempTimer();
    assert.ok(activeTimer);
    page.applyControlMode('temple');
    assert.equal(activeTimer.cleared, true);
    assert.equal(page.data.tempTempleActive, false);
    assert.equal(page._game.settings.controlMode, 'temple');

    // Clean teardown
    page.stopClock = () => {};
    page.onHide();
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.wx = previousWx;
    globalThis.setTimeout = previousSetTimeout;
    globalThis.clearTimeout = previousClearTimeout;
  }
});

test('AIX metadata preserves 480x352 layout and background hide/show recovers viewport, target changes, and canvas contexts cleanly', () => {
  // 1. Static <script def> and root <view> metadata contract
  const defMatch = ink.match(/<script def>\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(defMatch, '<script def> must exist');
  const defJson = JSON.parse(defMatch[1]);
  assert.equal(defJson.target, '_blank');
  assert.equal(defJson.schema?.data?.type, 'object');
  assert.match(ink, /class="app-shell app-viewport-fill\b/);
  assert.match(ink, /style="width:\s*480px;\s*height:\s*352px;\{\{shellViewportStyle\}\}"/);
  assert.equal(pageDefinition.data.shellViewportStyle, ' width: 100vw; height: 100vh;');

  const previousOrientation = globalThis.AbsoluteOrientationSensor;
  const previousWx = globalThis.wx;
  const previousInnerWidth = globalThis.innerWidth;
  const previousInnerHeight = globalThis.innerHeight;
  const previousSetTimeout = globalThis.setTimeout;
  const previousClearTimeout = globalThis.clearTimeout;
  const previousAddEventListener = globalThis.addEventListener;
  const previousRemoveEventListener = globalThis.removeEventListener;

  const sensors = [];
  const timers = [];
  let nextTimerId = 1;
  let bridgeCtxCreations = 0;
  let gazeCtxCreations = 0;
  const resizeListeners = new Set();

  globalThis.AbsoluteOrientationSensor = class extends FakeOrientationSensor {
    constructor(opts) {
      super(opts);
      sensors.push(this);
    }
  };
  globalThis.wx = {
    createCanvasContext(id) {
      if (id === 'bridgeConsoleCanvas') bridgeCtxCreations += 1;
      if (id === 'gazeCanvas') gazeCtxCreations += 1;
      return createFakeCanvasContext();
    },
  };
  globalThis.setTimeout = (callback, delay) => {
    const id = nextTimerId;
    nextTimerId += 1;
    const entry = { id, callback, delay, cleared: false };
    timers.push(entry);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    const found = timers.find((item) => item.id === id);
    if (found) found.cleared = true;
  };
  globalThis.addEventListener = (type, listener) => {
    if (type === 'resize') resizeListeners.add(listener);
  };
  globalThis.removeEventListener = (type, listener) => {
    if (type === 'resize') resizeListeners.delete(listener);
  };

  try {
    globalThis.innerWidth = 480;
    globalThis.innerHeight = 352;

    const page = createPage('bridge-hub', 'gaze');
    page._game = Game.startGame(page._game, 'tide-3', Date.now()).state;
    page.persist = () => true;
    page.showToast = () => {};
    page.startClock = () => {};
    page.stopClock = () => {};
    page.refreshFromClock = () => {};
    page._viewportSyncTimers = [];
    page.renderAll();

    // Activate gaze mode + 3D bridge console on bridge-hub
    assert.equal(page.syncControlModeRuntime(), true);
    sensors[0].emit('reading');
    page.syncBridgeConsoleRuntime();
    assert.equal(page._bridgeConsole.active, true);
    assert.equal(page._gaze.active, true);
    assert.equal(page.data.canvasWidth, 480);
    assert.equal(page.data.canvasHeight, 352);
    assert.equal(page.data.viewportHeight, 316);

    // 2. Going to background via onHide() in gaze mode on bridge-hub MUST NOT restart bridgeConsole
    page.onHide();
    assert.equal(page._bridgeConsole.active, false, 'onHide must keep bridgeConsole stopped even in gaze mode');
    assert.equal(page._gaze.active, false, 'onHide must stop gaze controller');
    assert.equal(page.data.gazeActive, false);
    assert.equal(sensors[0].stopped, 1);

    // 3. Re-entering while host briefly reports invalid transient 0x0 / 50x50 dimensions must NOT corrupt 480x352
    globalThis.innerWidth = 0;
    globalThis.innerHeight = 0;
    page.onShow();
    assert.equal(page.data.canvasWidth, 480);
    assert.equal(page.data.canvasHeight, 352);
    assert.equal(page.data.viewportHeight, 316);
    assert.equal(page._bridgeConsole.active, true);
    assert.equal(page._viewportSyncTimers.length, 3, 'onShow must schedule settle viewport sync timers');

    globalThis.innerWidth = 50;
    globalThis.innerHeight = 50;
    assert.equal(page.syncViewportMetrics(), false, 'tiny transient viewport must be ignored');
    assert.equal(page.data.canvasHeight, 352);

    // 4. Compact 480x168 card container (e.g. _current target) must not inflate viewportHeight past 168px
    globalThis.innerWidth = 480;
    globalThis.innerHeight = 168;
    page.onTargetChanged('_current', '_blank');
    assert.equal(page.data.hostTarget, '_current');
    assert.equal(page.data.canvasWidth, 480);
    assert.equal(page.data.canvasHeight, 168);
    assert.equal(page.data.viewportHeight, 132, 'compact 480x168 host must compute exact 132px viewportHeight without 240px floor inflation');
    assert.equal(page._bridgeConsole.height, 132);
    assert.equal(page._bridgeConsole.context, null, 'resizing canvas must invalidate stale bridgeConsole context');
    assert.equal(page._gaze.height, 168);
    assert.equal(page._gaze.context, null, 'resizing canvas must invalidate stale gaze context');

    // 5. Delayed settlement back to full-screen 480x352 via settle timer recovers full aspect ratio
    globalThis.innerWidth = 480;
    globalThis.innerHeight = 352;
    const settleTimers = timers.filter((item) => !item.cleared && [60, 220, 500].includes(item.delay));
    assert.ok(settleTimers.length >= 1, 'onTargetChanged must arm settle sync timers');
    settleTimers[0].callback();
    assert.equal(page.data.canvasWidth, 480);
    assert.equal(page.data.canvasHeight, 352);
    assert.equal(page.data.viewportHeight, 316);
    assert.equal(page._bridgeConsole.height, 316);
    assert.equal(page._gaze.height, 352);

    // Same-size forced target transition still invalidates canvas contexts to survive surface re-attachment
    const prevBridgeCtxCount = bridgeCtxCreations;
    page._bridgeConsole.context = createFakeCanvasContext();
    page._gaze.context = createFakeCanvasContext();
    page.onTargetChanged('_blank', '_current');
    assert.equal(page.data.hostTarget, '_blank');
    assert.equal(page._bridgeConsole.context, null);
    assert.equal(page._gaze.context, null);
    page._bridgeConsole.step(Date.now());
    assert.equal(bridgeCtxCreations, prevBridgeCtxCount + 1, 'bridgeConsole must re-acquire canvas context on next frame');

    // 6. onHide clears pending viewport sync timers cleanly
    const pendingBeforeHide = [...page._viewportSyncTimers];
    assert.ok(pendingBeforeHide.length > 0);
    page.onHide();
    assert.equal(page._viewportSyncTimers.length, 0);
    pendingBeforeHide.forEach((id) => {
      const entry = timers.find((item) => item.id === id);
      assert.equal(entry?.cleared, true);
    });

    // 7. onLoad registers resize listener and onUnload removes it cleanly
    const prevLocalStorage = globalThis.localStorage;
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    try {
      const freshPage = {
        ...pageDefinition,
        data: structuredClone(pageDefinition.data),
        setData(patch, callback) {
          Object.assign(this.data, patch);
          if (callback) callback();
        },
      };
      freshPage.onLoad();
      assert.equal(resizeListeners.size, 1);
      globalThis.innerWidth = 360;
      globalThis.innerHeight = 480;
      for (const listener of resizeListeners) listener();
      assert.equal(freshPage.data.canvasWidth, 360);
      assert.equal(freshPage.data.canvasHeight, 480);
      freshPage.onUnload();
      assert.equal(resizeListeners.size, 0);
    } finally {
      globalThis.localStorage = prevLocalStorage;
    }

    assert.ok(gazeCtxCreations >= 0);
  } finally {
    globalThis.AbsoluteOrientationSensor = previousOrientation;
    globalThis.wx = previousWx;
    globalThis.innerWidth = previousInnerWidth;
    globalThis.innerHeight = previousInnerHeight;
    globalThis.setTimeout = previousSetTimeout;
    globalThis.clearTimeout = previousClearTimeout;
    globalThis.addEventListener = previousAddEventListener;
    globalThis.removeEventListener = previousRemoveEventListener;
  }
});

