import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_TEMPLATES, TTS_VOICES } from '../game/content.js';
import {
  AIUI_TTS_RATE,
  DEFAULT_TTS_RATE,
  OVERDUE_ALERT_COOLDOWN_MS,
  TUTORIAL_TTS_RATE,
  VoiceTtsController,
} from '../interaction/voice-tts.js';
import {
  extractRecognitionResult,
  formatVoiceListenError,
  MAX_LISTEN_DURATION_MS,
  parseVoiceCommand,
  selectSupportedRecordingMimeType,
  VOICE_HOTWORD_PHRASES,
  VoiceListenController,
} from '../interaction/voice-commands.js';

function createFakeAiuiSpeechEnv({ rejectVoice = false } = {}) {
  const spoke = [];
  const tasks = [];
  const players = [];

  class FakeUtterance {
    constructor(text = '') {
      this.text = text;
      this.lang = 'en-US';
      this.voice = null;
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
    }
  }

  class FakeTask {
    constructor(utterance) {
      this.utterance = utterance;
      this.state = 'running';
      this.aborted = 0;
      this._resolve = null;
      this.finished = new Promise((resolve) => {
        this._resolve = resolve;
      });
    }

    abort() {
      this.aborted += 1;
      this.state = 'aborted';
      this._resolve?.({ duration: 0 });
    }

    complete() {
      this.state = 'completed';
      this._resolve?.({ duration: 3 });
    }
  }

  class FakeAudioPlayer {
    constructor(task) {
      this.task = task;
      this.played = 0;
      this.stopped = 0;
      this.destroyed = 0;
      this.paused = true;
      this.currentTime = 0;
      this.duration = 0;
      this.listeners = new Map();
      players.push(this);
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    emit(type) {
      for (const listener of [...(this.listeners.get(type) || [])]) {
        listener();
      }
    }

    play() {
      this.played += 1;
      this.paused = false;
    }

    stop() {
      this.stopped += 1;
      this.paused = true;
    }

    destroy() {
      this.destroyed += 1;
    }
  }

  const speechSynthesis = {
    speak(utterance, mode) {
      if (rejectVoice && utterance.voice) {
        throw new Error('unsupported voice');
      }
      spoke.push({
        text: utterance.text,
        voice: utterance.voice,
        rate: utterance.rate,
        mode,
      });
    },
    async synthesize(utterance) {
      if (rejectVoice && utterance.voice) {
        throw new Error('unsupported voice');
      }
      const task = new FakeTask(utterance);
      tasks.push(task);
      return task;
    },
  };

  return {
    env: {
      speechSynthesis,
      SpeechSynthesisUtterance: FakeUtterance,
      SpeechAudioPlayer: FakeAudioPlayer,
    },
    spoke,
    tasks,
    players,
  };
}

test('parseVoiceCommand resolves 15+ command classes including aliases, semantic mail options, and battle block', () => {
  const escortMail = EVENT_TEMPLATES.find((t) => t.id === 'star-core-escort');
  const budgetMail = EVENT_TEMPLATES.find((t) => t.id === 'frost-budget');
  const capsuleMail = EVENT_TEMPLATES.find((t) => t.id === 'hyper-signal-capsule');

  // 1-7: Three-zone bridge & screen navigation
  assert.deepEqual(parseVoiceCommand('左舷看资源'), { type: 'nav-bridge', zone: 'bridge-left', raw: '左舷看资源' });
  assert.deepEqual(parseVoiceCommand('回舰桥'), { type: 'nav-bridge', zone: 'bridge-center', raw: '回舰桥' });
  assert.deepEqual(parseVoiceCommand('右舷舰队'), { type: 'nav-bridge', zone: 'bridge-right', raw: '右舷舰队' });
  assert.deepEqual(parseVoiceCommand('展开星域'), { type: 'nav-starfield', raw: '展开星域' });
  assert.deepEqual(parseVoiceCommand('打开阵营贸易'), { type: 'nav-trade', raw: '打开阵营贸易' });
  assert.deepEqual(parseVoiceCommand('打开收件箱'), { type: 'nav-mail', raw: '打开收件箱' });
  assert.deepEqual(parseVoiceCommand('系统设置'), { type: 'nav-menu', raw: '系统设置' });

  // 8-9: Starfield aiming with fuzzy planet aliases
  assert.equal(parseVoiceCommand('定位月镜').planetId, 'moon-mirror-port');
  assert.equal(parseVoiceCommand('查看要塞').planetId, 'heavy-wall-fortress');
  assert.equal(parseVoiceCommand('瞄准霜环').planetId, 'frost-ring-2');
  assert.equal(parseVoiceCommand('找下一目标').type, 'aim-next');

  // 10-14: Expedition, colonization & fleet actions
  assert.equal(parseVoiceCommand('进攻零界').type, 'attack-planet');
  assert.equal(parseVoiceCommand('进攻零界').planetId, 'zero-boundary-core');
  assert.equal(parseVoiceCommand('攻击').type, 'attack-missing-target');
  assert.equal(parseVoiceCommand('殖民赤砂').planetId, 'red-sand-9');
  assert.equal(parseVoiceCommand('确认远征').type, 'confirm-expedition');
  assert.equal(parseVoiceCommand('加十').delta, 10);
  assert.equal(parseVoiceCommand('减十').delta, -10);
  assert.equal(parseVoiceCommand('拉满').type, 'maximize-investment');
  assert.equal(parseVoiceCommand('造船').type, 'build-fleet');
  assert.equal(parseVoiceCommand('修船').type, 'repair-fleet');
  assert.equal(parseVoiceCommand('领取产出').type, 'claim-output');

  // 15-17: Mail reading, mute, positional and semantic option keywords
  assert.equal(parseVoiceCommand('朗读邮件').type, 'tts-read');
  assert.equal(parseVoiceCommand('静音').type, 'tts-stop');
  assert.equal(parseVoiceCommand('选一').optionIndex, 0);
  assert.equal(parseVoiceCommand('第二个').optionIndex, 1);
  assert.equal(parseVoiceCommand('接受护航', { screen: 'mail-detail', activeEvent: escortMail }).optionIndex, 0);
  assert.equal(parseVoiceCommand('维持警戒', { screen: 'mail-detail', activeEvent: escortMail }).optionIndex, 1);
  assert.equal(parseVoiceCommand('批准预算', { screen: 'mail-detail', activeEvent: budgetMail }).optionIndex, 0);
  assert.equal(parseVoiceCommand('拆解实验舱', { screen: 'mail-detail', activeEvent: capsuleMail }).optionIndex, 1);

  // 18-20: System controls & strict 4.2s battle-skip block
  assert.equal(parseVoiceCommand('返回控制台').type, 'nav-console');
  assert.equal(parseVoiceCommand('控制台').type, 'nav-console');
  assert.equal(parseVoiceCommand('校准').type, 'recenter');
  assert.equal(parseVoiceCommand('返回').type, 'back');
  assert.equal(parseVoiceCommand('退出游戏').type, 'exit');
  assert.equal(parseVoiceCommand('返回', { screen: 'battle' }).type, 'blocked-battle');
  assert.equal(parseVoiceCommand('跳过', { screen: 'battle' }).type, 'blocked-battle');
  assert.equal(parseVoiceCommand('跳过教程', { screen: 'tutorial' }).type, 'tutorial-skip');
  assert.equal(parseVoiceCommand('下一张', { screen: 'tutorial' }).type, 'page-next');
  assert.equal(parseVoiceCommand('上一张', { screen: 'tutorial' }).type, 'page-prev');
  assert.equal(parseVoiceCommand('下一页', { screen: 'voice-commands' }).type, 'page-next');
  assert.equal(parseVoiceCommand('上一页', { screen: 'voice-commands' }).type, 'page-prev');
  assert.equal(parseVoiceCommand('语音指令列表').type, 'nav-voice-commands');
  assert.equal(parseVoiceCommand('新手教程').type, 'nav-tutorial');
  assert.deepEqual(parseVoiceCommand('镜腿操控'), { type: 'set-control-mode', mode: 'temple', raw: '镜腿操控' });
  assert.deepEqual(parseVoiceCommand('视线控制'), { type: 'set-control-mode', mode: 'gaze', raw: '视线控制' });
  assert.equal(parseVoiceCommand('选镜腿').mode, 'temple');
  assert.equal(parseVoiceCommand('用视线').mode, 'gaze');
  assert.equal(parseVoiceCommand('镜腿', { screen: 'tutorial' }).mode, 'temple');
  assert.equal(parseVoiceCommand('视线', { screen: 'tutorial' }).mode, 'gaze');
  assert.equal(parseVoiceCommand('切换操控模式').type, 'toggle-control-mode');
  assert.equal(parseVoiceCommand('打开音乐'), null);
});

test('VoiceTtsController respects critical/full/off priority gating and 60s overdue cooldown', async () => {
  let mode = 'critical';
  const mock = createFakeAiuiSpeechEnv();
  const speakingStates = [];
  const tts = new VoiceTtsController({
    env: mock.env,
    getMode: () => mode,
    onSpeakingChange: (val) => speakingStates.push(val),
  });

  // Default 'critical' mode: P0 speaks via enqueue (never chops off prior P0), auto P1 is muted, manual P1 speaks, P3 stays silent
  assert.equal(tts.speakImmediate(0, '抵达月镜港，大胜接管。').ok, true);
  assert.equal(mock.spoke.length, 1);
  assert.equal(mock.spoke[0].mode, 'enqueue');

  const autoMailInCritical = await tts.speakInterruptible('海帕来信', { manual: false });
  assert.equal(autoMailInCritical.ok, false);
  assert.equal(autoMailInCritical.reason, 'muted-by-mode');

  const manualMailInCritical = await tts.speakInterruptible('海帕来信', {
    voice: TTS_VOICES.secretary,
    rate: TUTORIAL_TTS_RATE,
    manual: true,
  });
  assert.equal(manualMailInCritical.ok, true);
  assert.equal(TTS_VOICES.secretary, 'female-tianmei');
  assert.equal(mock.tasks[0].utterance.voice, 'female-tianmei');
  assert.equal(mock.tasks[0].utterance.rate, AIUI_TTS_RATE);
  assert.equal(mock.spoke[0].rate, AIUI_TTS_RATE);
  assert.equal(AIUI_TTS_RATE, 1);
  assert.ok(DEFAULT_TTS_RATE > 1.1 && TUTORIAL_TTS_RATE > DEFAULT_TTS_RATE);
  assert.equal(mock.players.length, 1);
  assert.equal(mock.players[0].played, 1);
  assert.equal(tts.speaking, true);

  // Stopping long playback immediately calls stop(), destroy(), and task.abort()
  tts.stopLongPlayback();
  assert.equal(mock.players[0].stopped, 1);
  assert.equal(mock.players[0].destroyed, 1);
  assert.equal(mock.tasks[0].aborted, 1);
  assert.equal(tts.speaking, false);

  // Overdue alert enforces 60-second anti-spam cooldown
  assert.equal(tts.speakMaintenanceOverdue(10_000).ok, true);
  assert.equal(tts.speakMaintenanceOverdue(40_000).reason, 'cooldown');
  assert.equal(tts.speakMaintenanceOverdue(10_000 + OVERDUE_ALERT_COOLDOWN_MS).ok, true);

  // 'full' mode auto-reads P1 mail; P3 remains silent
  mode = 'full';
  const autoMailInFull = await tts.speakInterruptible('陆巡来信', {
    voice: TTS_VOICES.heavyWall,
    manual: false,
  });
  assert.equal(autoMailInFull.ok, true);
  assert.equal(tts.speakImmediate(3, '十秒收获').reason, 'muted-by-mode');

  // Higher-priority P0 alert interrupts active P1 player immediately
  tts.speakImmediate(0, '紧急战报');
  assert.equal(mock.players[1].stopped, 1);
  assert.equal(mock.players[1].destroyed, 1);

  // 'off' mode silences everything
  mode = 'off';
  assert.equal(tts.speakImmediate(0, '战报').reason, 'muted-by-mode');
  assert.equal((await tts.speakInterruptible('来信', { manual: true })).reason, 'muted-by-mode');
});

test('VoiceTtsController does not destroy SpeechAudioPlayer when synthesis task.finished resolves before playback ends', async () => {
  const mock = createFakeAiuiSpeechEnv();
  const tts = new VoiceTtsController({
    env: mock.env,
    getMode: () => 'full',
    pollIntervalMs: 15,
  });

  const res = await tts.speakInterruptible('海帕科技来信：科研船偏离航线请求护航。', {
    voice: TTS_VOICES.starCore,
    manual: true,
  });
  assert.equal(res.ok, true);
  const task = mock.tasks[0];
  const player = mock.players[0];
  player.duration = 10;
  player.currentTime = 1.2;

  // Synthesis finishes well before audio playback completes -> player must keep playing!
  task.complete();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(player.destroyed, 0, 'task.finished must NOT prematurely destroy SpeechAudioPlayer');
  assert.equal(tts.speaking, true);

  // Only when actual playback emits 'ended' should player be cleaned up
  player.currentTime = 10;
  player.paused = true;
  player.emit('ended');
  assert.equal(player.destroyed, 1);
  assert.equal(tts.speaking, false);

  // Also works via poll fallback when host updates currentTime/paused without emitting 'ended'
  await tts.speakInterruptible('陆巡重工来信：运输船队请求护航。', {
    voice: TTS_VOICES.heavyWall,
    manual: true,
  });
  const task2 = mock.tasks[1];
  const player2 = mock.players[1];
  player2.duration = 8;
  player2.currentTime = 2;
  task2.complete();
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(player2.destroyed, 0);
  player2.currentTime = 8;
  player2.paused = true;
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.equal(player2.destroyed, 1);
  assert.equal(tts.speaking, false);

  // Consecutive short broadcasts enqueue without interrupting each other, while rapid duplicate P2 dedupes
  assert.equal(tts.speakImmediate(2, '已建造二十艘舰船。', { now: 1000 }).mode, 'enqueue');
  assert.equal(tts.speakImmediate(2, '已建造二十艘舰船。', { now: 2000 }).reason, 'deduped');
  assert.equal(tts.speakImmediate(2, '已维修十艘舰船。', { now: 2100 }).mode, 'enqueue');
  assert.equal(mock.spoke.length, 2);

  // Browser Web Speech fallback: stopLongPlayback() while idle must NOT cancel active P0 short speech
  let cancelCalls = 0;
  const webSpoke = [];
  const webTts = new VoiceTtsController({
    env: {
      speechSynthesis: {
        speak(u) { webSpoke.push(u); },
        cancel() { cancelCalls += 1; },
      },
      SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    },
    getMode: () => 'critical',
  });
  assert.equal(webTts.speakImmediate(0, '抵达月镜港，大胜接管。').ok, true);
  webTts.stopLongPlayback();
  assert.equal(cancelCalls, 0, 'leaving result screen must not cancel P0 speech when no mail narration is playing');
  webTts.stopAll();
  assert.equal(cancelCalls, 1, 'stopAll on hide/unload must cancel browser speech');
});

test('VoiceTtsController falls back to voice=null when device rejects voice ID and degrades cleanly when API absent', async () => {
  const rejectMock = createFakeAiuiSpeechEnv({ rejectVoice: true });
  const tts = new VoiceTtsController({ env: rejectMock.env, getMode: () => 'full' });

  const immediate = tts.speakImmediate(0, '战报', { voice: TTS_VOICES.starCore });
  assert.equal(immediate.ok, true);
  assert.equal(immediate.voice, null);

  const longRes = await tts.speakInterruptible('邮件内容', { voice: TTS_VOICES.heavyWall, manual: true });
  assert.equal(longRes.ok, true);
  assert.equal(rejectMock.tasks[0].utterance.voice, null);
  tts.stopAll();

  // Zero-error degradation with empty environment
  const silentTts = new VoiceTtsController({ env: {}, getMode: () => 'full' });
  assert.equal(silentTts.isAvailable(), false);
  assert.equal(silentTts.speakImmediate(0, '战报').reason, 'unavailable');
  assert.equal((await silentTts.speakInterruptible('邮件', { manual: true })).reason, 'unavailable');
  silentTts.stopAll();
});

test('VoiceTtsController recovers when Rokid AIUI synthesize task rejects asynchronously or fails completely', async () => {
  const spoke = [];
  const tasks = [];
  const players = [];

  class FakeUtterance {
    constructor(text = '') {
      this.text = text;
      this.lang = 'en-US';
      this.voice = null;
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
    }
  }

  class AsyncFailTask {
    constructor(utterance) {
      this.utterance = utterance;
      this.state = 'running';
      this.listeners = new Map();
      this._resolve = null;
      this._reject = null;
      this.finished = new Promise((resolve, reject) => {
        this._resolve = resolve;
        this._reject = reject;
      });
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    failAsync() {
      this.state = 'errored';
      for (const fn of [...(this.listeners.get('error') || [])]) fn();
      this._reject?.(new Error('rokid tts mismatch'));
    }

    abort() {
      this.state = 'aborted';
      this._resolve?.({ duration: 0 });
    }
  }

  class FakePlayer {
    constructor(task) {
      this.task = task;
      this.played = 0;
      this.destroyed = 0;
      this.paused = true;
      this.currentTime = 0;
      this.listeners = new Map();
      players.push(this);
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    play() {
      this.played += 1;
      this.paused = false;
    }

    stop() {
      this.paused = true;
    }

    destroy() {
      this.destroyed += 1;
    }
  }

  const tts = new VoiceTtsController({
    env: {
      speechSynthesis: {
        speak(u, mode) {
          spoke.push({ text: u.text, voice: u.voice, rate: u.rate, mode });
        },
        async synthesize(u) {
          const t = new AsyncFailTask(u);
          tasks.push(t);
          return t;
        },
      },
      SpeechSynthesisUtterance: FakeUtterance,
      SpeechAudioPlayer: FakePlayer,
    },
    getMode: () => 'full',
  });

  // Attempt 0 uses requested voice at rate=1; when Rokid TTS rejects task asynchronously,
  // controller automatically retries with bare default utterance (voice=null, rate=1).
  const res = await tts.speakInterruptible('欢迎登上舰桥', {
    voice: TTS_VOICES.secretary,
    rate: TUTORIAL_TTS_RATE,
    manual: true,
  });
  assert.equal(res.ok, true);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].utterance.voice, 'female-tianmei');
  assert.equal(tasks[0].utterance.rate, 1);

  tasks[0].failAsync();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(tasks.length, 2, 'async voice rejection must retry with default bare utterance');
  assert.equal(tasks[1].utterance.voice, null);
  assert.equal(tasks[1].utterance.rate, 1);
  assert.equal(players[0].destroyed, 1);
  assert.equal(players[1].played, 1);
  assert.equal(tts.unsupportedVoiceIds.has('female-tianmei'), true);

  // If even bare synthesize fails asynchronously, controller falls back to direct speechSynthesis.speak()
  tasks[1].failAsync();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(spoke.length, 1);
  assert.equal(spoke[0].voice, null);
  assert.equal(spoke[0].rate, 1);
  assert.equal(tts.speaking, false);
  tts.stopAll();
});

test('VoiceTtsController browser preview prefers local offline voices and retries on error or autoplay block', async () => {
  const utterances = [];
  const edgeVoices = [
    { name: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', lang: 'zh-CN', localService: false },
    { name: 'Google 普通话（中国大陆）', lang: 'zh-CN', localService: false },
    { name: 'Microsoft Huihui - Chinese (Simplified, PRC)', lang: 'zh-CN', localService: true },
    { name: 'Microsoft Yaoyao - Chinese (Simplified, PRC)', lang: 'zh-CN', localService: true },
    { name: 'Microsoft Kangkang - Chinese (Simplified, PRC)', lang: 'zh-CN', localService: true },
  ];

  const tts = new VoiceTtsController({
    env: {
      speechSynthesis: {
        paused: false,
        getVoices() { return edgeVoices; },
        speak(u) { utterances.push(u); },
        cancel() {},
        resume() {},
      },
      SpeechSynthesisUtterance: class {
        constructor(text) {
          this.text = text;
          this.voice = null;
          this.rate = 1;
          this.pitch = 1;
          this.volume = 1;
        }
      },
    },
    getMode: () => 'full',
  });

  // Must pick local Yaoyao (localService=true), NOT online Xiaoxiao or blocked Google 普通话
  await tts.speakInterruptible('新手教程第一页', {
    voice: TTS_VOICES.secretary,
    rate: TUTORIAL_TTS_RATE,
    manual: true,
  });
  assert.equal(utterances.length, 1);
  assert.equal(utterances[0].voice?.name, 'Microsoft Yaoyao - Chinese (Simplified, PRC)');
  assert.equal(utterances[0].voice?.localService, true);
  assert.equal(utterances[0].rate, TUTORIAL_TTS_RATE);

  // If browser emits synthesis-failed, retries once with voice=null and rate=1
  utterances[0].onerror({ error: 'synthesis-failed' });
  assert.equal(utterances.length, 2);
  assert.equal(utterances[1].voice, null);
  assert.equal(utterances[1].rate, 1);

  // If initial boot hits autoplay 'not-allowed', retryPendingAutoplay replays on first gesture
  await tts.speakInterruptible('自动播报测试', { voice: TTS_VOICES.secretary, manual: true });
  assert.equal(utterances.length, 3);
  utterances[2].onerror({ error: 'not-allowed' });
  assert.equal(tts.speaking, false);
  assert.equal(tts.retryPendingAutoplay(), true);
  assert.equal(utterances.length, 4);
  tts.stopAll();
});

test('VoiceListenController handles SpeechRecognition results, 6s auto-stop, permission denial, and missing API gracefully', async () => {
  // Missing API degrades with zero throw
  const errors = [];
  const noApi = new VoiceListenController({
    env: {},
    onError: (msg, code) => errors.push({ msg, code }),
  });
  assert.equal(noApi.isSupported(), false);
  assert.equal(noApi.start(), false);
  assert.equal(errors[0].code, 'unsupported');

  // Fake SpeechRecognition lifecycle
  const instances = [];
  class FakeSpeechRecognition {
    constructor() {
      this.started = 0;
      this.stopped = 0;
      this.aborted = 0;
      instances.push(this);
    }

    start() {
      this.started += 1;
    }

    stop() {
      this.stopped += 1;
    }

    abort() {
      this.aborted += 1;
    }
  }

  const transcripts = [];
  const states = [];
  const recErrors = [];
  const controller = new VoiceListenController({
    env: { SpeechRecognition: FakeSpeechRecognition },
    maxDurationMs: 60,
    onStateChange: (v) => states.push(v),
    onTranscript: (t) => transcripts.push(t),
    onError: (msg, code) => recErrors.push({ msg, code }),
  });

  // Result delivery cleans up and emits transcript
  assert.equal(controller.start(), true);
  assert.equal(instances[0].lang, 'zh-CN');
  assert.equal(instances[0].continuous, false);
  assert.equal(controller.listening, true);
  instances[0].onresult({ resultIndex: 0, results: [[{ transcript: '定位月镜' }]] });
  assert.deepEqual(transcripts, ['定位月镜']);
  assert.equal(controller.listening, false);
  assert.equal(instances[0].stopped, 1);

  // Permission denial ('not-allowed') reports friendly error and aborts cleanly
  assert.equal(controller.start(), true);
  instances[1].onerror({ error: 'not-allowed' });
  assert.equal(controller.listening, false);
  assert.equal(instances[1].aborted, 1);
  assert.match(recErrors.at(-1).msg, /麦克风权限/);

  // Auto-stop after maxDurationMs
  assert.equal(MAX_LISTEN_DURATION_MS, 6000);
  assert.equal(controller.start(), true);
  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal(controller.listening, false);
  assert.equal(instances[2].stopped, 1);
  controller.abort();
});

test('VoiceListenController preserves onresult across stop() finalization, handles interim/item() results, and retries default lang', async () => {
  const instances = [];
  class FinalizeSpeechRecognition {
    constructor() {
      this.started = 0;
      this.stopped = 0;
      this.aborted = 0;
      instances.push(this);
    }

    start() { this.started += 1; }
    stop() { this.stopped += 1; }
    abort() { this.aborted += 1; }
  }

  const transcripts = [];
  const errors = [];
  const controller = new VoiceListenController({
    env: {},
    speechModule: { SpeechRecognition: FinalizeSpeechRecognition },
    maxDurationMs: 40,
    finalizeGraceMs: 250,
    logger: null,
    onTranscript: (t) => transcripts.push(t),
    onError: (msg, code) => errors.push({ msg, code }),
  });

  // 1. SpeechRecognition resolved from injected 'speech' module even when globalThis lacks it
  assert.equal(controller.isSupported(), true);
  assert.equal(controller.start(), true);
  assert.equal(instances.length, 1);

  // Wait for auto-stop timeout -> listening becomes false, rec.stop() called, BUT rec.onresult MUST stay attached!
  await new Promise((resolve) => setTimeout(resolve, 65));
  assert.equal(controller.listening, false);
  assert.equal(instances[0].stopped, 1);
  assert.equal(typeof instances[0].onresult, 'function', 'onresult must stay attached after stop() for host finalization');

  // Host delivers finalized result via WebIDL item() interface AFTER stop()
  instances[0].onresult({
    resultIndex: 0,
    results: {
      length: 1,
      item(i) {
        return i === 0 ? { isFinal: true, item: () => ({ transcript: '展开星域' }) } : null;
      },
    },
  });
  assert.deepEqual(transcripts, ['展开星域']);

  // 2. Interim result is buffered rather than closing prematurely; if onend arrives next, interim is delivered
  assert.equal(controller.start(), true);
  instances[1].onresult({
    resultIndex: 0,
    results: [{ isFinal: false, 0: { transcript: '建造' } }],
  });
  assert.equal(controller.listening, true, 'interim result must not terminate recognition early');
  instances[1].onend();
  assert.equal(controller.listening, false);
  assert.deepEqual(transcripts, ['展开星域', '建造']);

  // 3. language-not-supported retries automatically with host default lang=''
  assert.equal(controller.start(), true);
  assert.equal(instances[2].lang, 'zh-CN');
  instances[2].onerror({ error: 'language-not-supported', message: 'zh-CN rejected' });
  assert.equal(instances.length, 4);
  assert.equal(instances[3].lang, '');
  instances[3].onresult({ resultIndex: 0, results: [[{ transcript: '右舷' }]] });
  assert.deepEqual(transcripts, ['展开星域', '建造', '右舷']);

  // 4. Error messages expose clear diagnostic codes
  assert.match(formatVoiceListenError('InvalidStateError'), /\[InvalidStateError\]/);
  assert.match(formatVoiceListenError('network'), /\[network\]/);
  assert.match(formatVoiceListenError('no-speech'), /\[no-speech\]/);
  assert.equal(extractRecognitionResult({ resultIndex: 0, results: [[{ transcript: '左舷' }]] }).transcript, '左舷');
  controller.abort();
});

test('VoiceListenController falls back to SpeechRecognitionSession + MediaRecorder pipeline, serializes chunks, stops mic tracks, and delivers final result on close', async () => {
  const stoppedTracks = [];
  const writtenChunks = [];
  let writerClosed = 0;
  let capturedSessionOptions = null;
  let getUserMediaConstraints = [];
  let recorderInstance = null;
  let sessionInstance = null;

  class FailingDirectRecognition {
    start() {
      const err = new Error('direct recognition blocked');
      err.name = 'InvalidStateError';
      throw err;
    }
    stop() {}
    abort() {}
  }

  class FakeMediaRecorder {
    static isTypeSupported(type) {
      return type === 'audio/ogg;codecs=opus' || type === 'audio/wav';
    }

    constructor(stream, opts) {
      this.stream = stream;
      this.mimeType = opts.mimeType;
      this.state = 'inactive';
      recorderInstance = this;
    }

    start() {
      this.state = 'recording';
    }

    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: { size: 128, tag: 'final-chunk' } });
      this.onstop?.();
    }
  }

  class FakeSpeechRecognitionSession {
    static async getCapabilities() {
      return {
        audioFormats: [{ mimeType: 'audio/ogg;codecs=opus' }],
        interimResults: true,
        phrases: true,
      };
    }

    constructor(opts) {
      capturedSessionOptions = opts;
      sessionInstance = this;
      this.audio = {
        getWriter() {
          return {
            async write(chunk) {
              writtenChunks.push(chunk);
            },
            async close() {
              writerClosed += 1;
              // Simulate host delivering final result right after writer.close()
              sessionInstance.onresult?.({
                resultIndex: 0,
                results: [[{ transcript: '进攻月镜港' }]],
              });
            },
            async abort() {},
          };
        },
      };
    }
  }

  const fakeEnv = {
    MediaRecorder: FakeMediaRecorder,
    navigator: {
      permissions: {
        async query() { return { state: 'granted' }; },
      },
      mediaDevices: {
        async getUserMedia(constraints) {
          getUserMediaConstraints.push(constraints);
          // Simulate device rejecting wearer mode once -> must fall back cleanly to { audio: true }
          if (constraints?.audio?.microphoneMode === 'wearer') {
            const err = new Error('wearer unsupported');
            err.name = 'OverconstrainedError';
            throw err;
          }
          return {
            getTracks() {
              return [{
                stop() { stoppedTracks.push('mic-track'); },
              }];
            },
          };
        },
      },
    },
  };

  assert.equal(
    selectSupportedRecordingMimeType(FakeMediaRecorder, { audioFormats: [{ mimeType: 'audio/ogg;codecs=opus' }] }),
    'audio/ogg;codecs=opus',
  );
  assert.ok(VOICE_HOTWORD_PHRASES.length >= 20);

  const transcripts = [];
  const errors = [];
  const controller = new VoiceListenController({
    env: fakeEnv,
    speechModule: {
      SpeechRecognition: FailingDirectRecognition,
      SpeechRecognitionSession: FakeSpeechRecognitionSession,
    },
    maxDurationMs: 5000,
    finalizeGraceMs: 500,
    logger: null,
    onTranscript: (t) => transcripts.push(t),
    onError: (msg, code) => errors.push({ msg, code }),
  });

  // Tier 1 throws InvalidStateError -> automatically falls back to Tier 2 SpeechRecognitionSession
  assert.equal(controller.start(), true);
  assert.equal(controller.listening, true);

  // Let async startup resolve (permissions -> capabilities -> getUserMedia fallback -> recorder.start)
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(getUserMediaConstraints.length, 2);
  assert.equal(getUserMediaConstraints[0].audio.microphoneMode, 'wearer');
  assert.equal(getUserMediaConstraints[1].audio, true);
  assert.equal(capturedSessionOptions.audio.mimeType, 'audio/ogg;codecs=opus');
  assert.ok(Array.isArray(capturedSessionOptions.phrases));
  assert.equal(recorderInstance.state, 'recording');

  // Emit an audio chunk while recording, then gracefully stop()
  recorderInstance.ondataavailable({ data: { size: 64, tag: 'chunk-1' } });
  controller.stop({ reason: 'timeout' });
  await new Promise((resolve) => setTimeout(resolve, 30));

  assert.equal(controller.listening, false);
  assert.equal(stoppedTracks.length, 1, 'microphone tracks must be stopped on completion');
  assert.equal(writtenChunks.length, 2, 'both mid-stream and final recorder chunks must be serialized and written');
  assert.equal(writerClosed, 1, 'writer must be closed to trigger final ASR result');
  assert.deepEqual(transcripts, ['进攻月镜港']);
  assert.equal(errors.length, 0);
});

test('VoiceListenController Session fallback reports denied microphone permission immediately without opening stream', async () => {
  let getUserMediaCalled = 0;
  class FakeMediaRecorder {
    static isTypeSupported() { return true; }
  }
  class FakeSession {
    static async getCapabilities() { return { audioFormats: [{ mimeType: 'audio/wav' }] }; }
  }

  const errors = [];
  const controller = new VoiceListenController({
    env: {
      MediaRecorder: FakeMediaRecorder,
      navigator: {
        permissions: {
          async query() { return { state: 'denied' }; },
        },
        mediaDevices: {
          async getUserMedia() {
            getUserMediaCalled += 1;
            return { getTracks: () => [] };
          },
        },
      },
    },
    speechModule: { SpeechRecognitionSession: FakeSession },
    logger: null,
    onError: (msg, code) => errors.push({ msg, code }),
  });

  assert.equal(controller.start(), true);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(getUserMediaCalled, 0);
  assert.equal(controller.listening, false);
  assert.equal(errors[0].code, 'not-allowed');
  assert.match(errors[0].msg, /麦克风权限/);
});
