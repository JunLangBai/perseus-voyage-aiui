import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_TEMPLATES, TTS_VOICES } from '../game/content.js';
import {
  OVERDUE_ALERT_COOLDOWN_MS,
  VoiceTtsController,
} from '../interaction/voice-tts.js';
import {
  MAX_LISTEN_DURATION_MS,
  parseVoiceCommand,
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
      spoke.push({ text: utterance.text, voice: utterance.voice, mode });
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
    voice: TTS_VOICES.starCore,
    manual: true,
  });
  assert.equal(manualMailInCritical.ok, true);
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
});
