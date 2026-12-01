// Unified Voice Intent Parser & On-Demand SpeechRecognition / SpeechRecognitionSession Controller (v2.2)
// Shared by Page onVoiceWakeup(event), on-demand SpeechRecognition, and SpeechRecognitionSession + MediaRecorder fallback
// (RECORD_AUDIO, <= 6s auto-stop, graceful result finalization, and explicit diagnostic codes).

import { PLANETS } from '../game/content.js';

export const MAX_LISTEN_DURATION_MS = 6000;
export const FINALIZE_GRACE_MS = 1800;
const RECORDER_TIMESLICE_MS = 250;
const RECORDER_STOP_TIMEOUT_MS = 450;

const PREFERRED_RECORDING_MIME_TYPES = Object.freeze([
  'audio/ogg;codecs=opus',
  'audio/wav',
]);

export const VOICE_HOTWORD_PHRASES = Object.freeze([
  ...[
    '控制台',
    '左舷',
    '中枢',
    '右舷',
    '星图',
    '展开星域',
    '建造',
    '造船',
    '维修',
    '修船',
    '贸易',
    '邮件',
    '朗读',
    '停止朗读',
    '选一',
    '选二',
    '定位',
    '下一目标',
    '殖民',
    '攻击',
    '进攻',
    '加十',
    '减十',
    '拉满',
    '确认远征',
    '校准',
    '返回',
    '镜腿操控',
    '视线控制',
    '新手教程',
    '语音指令列表',
  ],
  ...PLANETS.map((planet) => planet.name),
].map((phrase) => Object.freeze({ phrase, boost: 5 })));

function normalizeUtterance(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[，。！？、,.!?\s]+/g, '');
}

export function findPlanetInVoiceText(text, planets = PLANETS) {
  const normalized = normalizeUtterance(text);
  if (!normalized) return null;
  for (const planet of planets) {
    const candidates = [planet.name, ...(planet.aliases || [])];
    for (const alias of candidates) {
      if (normalized.includes(normalizeUtterance(alias))) {
        return planet;
      }
    }
  }
  return null;
}

function matchMailOptionKeyword(normalized, activeEvent) {
  if (!activeEvent || !Array.isArray(activeEvent.options)) return -1;
  for (let index = 0; index < activeEvent.options.length; index += 1) {
    const option = activeEvent.options[index];
    const keywords = [
      ...(Array.isArray(option.voiceKeywords) ? option.voiceKeywords : []),
      option.label,
    ];
    for (const kw of keywords) {
      const clean = normalizeUtterance(kw);
      if (clean && normalized.includes(clean)) {
        return index;
      }
    }
  }
  return -1;
}

export function parseVoiceCommand(rawText, context = {}) {
  const normalized = normalizeUtterance(rawText);
  if (!normalized) return null;

  const screen = context.screen || '';
  const activeEvent = context.activeEvent || null;

  // Battle CG (4.2s) strictly prohibits back/skip by voice
  if (screen === 'battle') {
    if (normalized.includes('跳过') || normalized.includes('返回') || normalized.includes('上一级')) {
      return { type: 'blocked-battle', raw: rawText };
    }
  }

  // Tutorial & paginated reference controls
  if (
    screen === 'tutorial'
    && (
      normalized.includes('跳过')
      || normalized.includes('结束教程')
      || normalized.includes('关闭教程')
    )
  ) {
    return { type: 'tutorial-skip', raw: rawText };
  }
  if (
    normalized.includes('下一张')
    || normalized.includes('下一页')
    || normalized.includes('继续教程')
  ) {
    return { type: 'page-next', raw: rawText };
  }
  if (normalized.includes('上一张') || normalized.includes('上一页')) {
    return { type: 'page-prev', raw: rawText };
  }

  // Mail reading / TTS controls
  if (
    normalized.includes('停止朗读')
    || normalized.includes('静音')
    || normalized.includes('闭嘴')
    || normalized.includes('别念')
  ) {
    return { type: 'tts-stop', raw: rawText };
  }
  if (
    normalized.includes('朗读')
    || normalized.includes('重读')
    || normalized.includes('读邮件')
    || normalized.includes('念一下')
  ) {
    return { type: 'tts-read', raw: rawText };
  }

  // Mail option selection (positional or semantic option keyword)
  if (
    normalized.includes('选一')
    || normalized.includes('第一个')
    || normalized.includes('第一项')
    || normalized.includes('选项一')
    || normalized.includes('选1')
  ) {
    return { type: 'mail-option', optionIndex: 0, raw: rawText };
  }
  if (
    normalized.includes('选二')
    || normalized.includes('第二个')
    || normalized.includes('第二项')
    || normalized.includes('选项二')
    || normalized.includes('选2')
  ) {
    return { type: 'mail-option', optionIndex: 1, raw: rawText };
  }
  if (screen === 'mail-detail' && activeEvent) {
    const semanticIdx = matchMailOptionKeyword(normalized, activeEvent);
    if (semanticIdx >= 0) {
      return { type: 'mail-option', optionIndex: semanticIdx, raw: rawText };
    }
  }

  // Expedition investment adjustments & confirm
  if (normalized.includes('确认远征') || normalized.includes('开始远征') || normalized.includes('确认出征')) {
    return { type: 'confirm-expedition', raw: rawText };
  }
  if (normalized.includes('拉满') || normalized.includes('最大投入') || normalized.includes('全部投入')) {
    return { type: 'maximize-investment', raw: rawText };
  }
  if (normalized.includes('加十') || normalized.includes('加10') || normalized.includes('增加十')) {
    return { type: 'adjust-investment', delta: 10, raw: rawText };
  }
  if (normalized.includes('减十') || normalized.includes('减10') || normalized.includes('减少十')) {
    return { type: 'adjust-investment', delta: -10, raw: rawText };
  }

  // Expedition attack & colonization
  if (normalized.includes('攻击') || normalized.includes('进攻')) {
    const planet = findPlanetInVoiceText(normalized);
    if (planet) {
      return { type: 'attack-planet', planetId: planet.id, planetName: planet.name, raw: rawText };
    }
    return { type: 'attack-missing-target', raw: rawText };
  }
  if (normalized.includes('殖民')) {
    const planet = findPlanetInVoiceText(normalized);
    if (planet) {
      return { type: 'colonize-planet', planetId: planet.id, planetName: planet.name, raw: rawText };
    }
    if (screen === 'planet' || screen === 'colonize') {
      return { type: 'colonize-current', raw: rawText };
    }
  }

  // Starfield aiming (specific planet or next recommended target)
  if (normalized.includes('下一目标') || normalized.includes('推荐目标')) {
    return { type: 'aim-next', raw: rawText };
  }
  if (
    normalized.includes('定位')
    || normalized.includes('查看')
    || normalized.includes('瞄准')
    || normalized.includes('搜索')
  ) {
    const planet = findPlanetInVoiceText(normalized);
    if (planet) {
      return { type: 'aim-planet', planetId: planet.id, planetName: planet.name, raw: rawText };
    }
  }

  // Fleet & harvest commands
  if (normalized.includes('建造') || normalized.includes('造船')) {
    return { type: 'build-fleet', raw: rawText };
  }
  if (normalized.includes('维修') || normalized.includes('修船')) {
    return { type: 'repair-fleet', raw: rawText };
  }
  if (normalized.includes('领取') || normalized.includes('收获')) {
    return { type: 'claim-output', raw: rawText };
  }

  // Three-zone bridge & screen direct navigation
  if (
    normalized.includes('控制台')
    || normalized.includes('总控台')
    || normalized.includes('主界面')
    || normalized.includes('回控制台')
  ) {
    return { type: 'nav-console', raw: rawText };
  }
  if (normalized.includes('星图') || normalized.includes('展开星域') || normalized.includes('星域') || normalized.includes('看星球') || normalized.includes('地图')) {
    return { type: 'nav-starfield', raw: rawText };
  }
  if (normalized.includes('总览') || normalized.includes('左舷') || normalized.includes('看资源')) {
    return { type: 'nav-bridge', zone: 'bridge-left', raw: rawText };
  }
  if (normalized.includes('回舰桥') || normalized.includes('中枢') || normalized.includes('舰桥')) {
    return { type: 'nav-bridge', zone: 'bridge-center', raw: rawText };
  }
  if (normalized.includes('舰队') || normalized.includes('右舷')) {
    return { type: 'nav-bridge', zone: 'bridge-right', raw: rawText };
  }
  if (normalized.includes('贸易') || normalized.includes('交易')) {
    return { type: 'nav-trade', raw: rawText };
  }
  if (normalized.includes('邮件') || normalized.includes('收件箱') || normalized.includes('邮箱')) {
    return { type: 'nav-mail', raw: rawText };
  }
  if (
    normalized.includes('语音指令')
    || normalized.includes('指令列表')
    || normalized.includes('语音列表')
    || normalized.includes('指令表')
    || normalized.includes('查看指令')
  ) {
    return { type: 'nav-voice-commands', raw: rawText };
  }
  if (
    normalized.includes('新手教程')
    || normalized.includes('重看教程')
    || normalized.includes('播放教程')
    || normalized.includes('玩法介绍')
    || normalized.includes('教程')
  ) {
    return { type: 'nav-tutorial', raw: rawText };
  }
  if (normalized.includes('菜单') || normalized.includes('设置')) {
    return { type: 'nav-menu', raw: rawText };
  }

  // Control mode switching (works anytime including tutorial control-choice slide)
  if (
    normalized.includes('镜腿操控')
    || normalized.includes('镜腿模式')
    || normalized.includes('镜腿操作')
    || normalized.includes('用镜腿')
    || normalized.includes('选镜腿')
    || normalized.includes('切换镜腿')
    || normalized.includes('切镜腿')
    || (screen === 'tutorial' && normalized === '镜腿')
  ) {
    return { type: 'set-control-mode', mode: 'temple', raw: rawText };
  }
  if (
    normalized.includes('视线控制')
    || normalized.includes('视线模式')
    || normalized.includes('视线操作')
    || normalized.includes('用视线')
    || normalized.includes('选视线')
    || normalized.includes('切换视线')
    || normalized.includes('切视线')
    || (screen === 'tutorial' && normalized === '视线')
  ) {
    return { type: 'set-control-mode', mode: 'gaze', raw: rawText };
  }
  if (
    normalized.includes('切换操控模式')
    || normalized.includes('切换操作模式')
    || normalized.includes('切换操作方式')
  ) {
    return { type: 'toggle-control-mode', raw: rawText };
  }

  // System controls
  if (normalized.includes('校准') || normalized.includes('回正')) {
    return { type: 'recenter', raw: rawText };
  }
  if (normalized.includes('退出')) {
    return { type: 'exit', raw: rawText };
  }
  if (normalized.includes('返回') || normalized.includes('上一级')) {
    return { type: 'back', raw: rawText };
  }

  return null;
}

function readResultItem(collection, index) {
  if (!collection) return null;
  if (typeof collection.item === 'function') {
    try {
      const item = collection.item(index);
      if (item !== undefined && item !== null) return item;
    } catch {
      // Fall through to bracket indexing.
    }
  }
  return collection[index] ?? null;
}

export function extractRecognitionResult(event) {
  const results = event?.results;
  if (!results) return { transcript: '', isFinal: true };
  const length = Number(results.length) || 0;
  const startIndex = Number.isInteger(event?.resultIndex) && event.resultIndex >= 0
    ? event.resultIndex
    : 0;

  const finalParts = [];
  const interimParts = [];

  if (length > 0) {
    for (let i = startIndex; i < length; i += 1) {
      const res = readResultItem(results, i);
      const alt = readResultItem(res, 0);
      const text = String(alt?.transcript || '').trim();
      if (!text) continue;
      if (res?.isFinal === false) {
        interimParts.push(text);
      } else {
        finalParts.push(text);
      }
    }
    if (finalParts.length === 0 && interimParts.length === 0 && startIndex > 0) {
      const res0 = readResultItem(results, 0);
      const alt0 = readResultItem(res0, 0);
      const text0 = String(alt0?.transcript || '').trim();
      if (text0) {
        if (res0?.isFinal === false) interimParts.push(text0);
        else finalParts.push(text0);
      }
    }
  } else {
    const res0 = readResultItem(results, startIndex) || readResultItem(results, 0);
    const alt0 = readResultItem(res0, 0);
    const text0 = String(alt0?.transcript || '').trim();
    if (text0) {
      if (res0?.isFinal === false) interimParts.push(text0);
      else finalParts.push(text0);
    }
  }

  if (finalParts.length > 0) {
    return { transcript: finalParts.join(''), isFinal: true };
  }
  if (interimParts.length > 0) {
    return { transcript: interimParts.join(''), isFinal: false };
  }
  return { transcript: '', isFinal: true };
}

export function formatVoiceListenError(rawCode, detail = '') {
  const code = String(rawCode || 'error').trim() || 'error';
  const lower = code.toLowerCase();
  if (
    lower === 'not-allowed'
    || lower === 'notallowederror'
    || lower === 'permissiondeniederror'
    || lower === 'service-not-allowed'
  ) {
    return `未授予麦克风权限，请在手机 Rokid App 开启录音权限 [${code}]。`;
  }
  if (lower === 'invalidstateerror') {
    return `语音需在交互态开启，请喊「乐奇」或单击确认重试 [${code}]。`;
  }
  if (lower === 'no-speech') {
    return `未检测到说话声音，请靠近重试 [${code}]。`;
  }
  if (lower === 'audio-capture' || lower === 'notfounderror' || lower === 'notreadableerror') {
    return `麦克风采集失败，请检查眼镜收音占用 [${code}]。`;
  }
  if (lower === 'network') {
    return `语音识别网络异常，请检查眼镜/手机联网 [${code}]。`;
  }
  if (lower === 'language-not-supported') {
    return `当前语音服务不支持中文识别 [${code}]。`;
  }
  if (lower === 'format-unsupported') {
    return `当前设备无匹配录音编码格式 [${code}]。`;
  }
  if (lower === 'unsupported') {
    return `当前环境未提供语音识别接口 [${code}]。`;
  }
  if (lower === 'empty') {
    return '未识别到语音指令，请重试。';
  }
  if (lower === 'nomatch') {
    return '未匹配到语音指令，请重试。';
  }
  const suffix = detail ? ` ${String(detail).slice(0, 24)}` : '';
  return `语音监听异常 [${code}${suffix}]，请重试或用唤醒词。`;
}

export function selectSupportedRecordingMimeType(MediaRecorderCtor, capabilities) {
  if (typeof MediaRecorderCtor !== 'function' || typeof MediaRecorderCtor.isTypeSupported !== 'function') {
    return '';
  }
  const formats = Array.isArray(capabilities?.audioFormats) ? capabilities.audioFormats : [];
  const normalizedFormats = formats
    .map((entry) => String(entry?.mimeType || entry || '').trim().toLowerCase())
    .filter(Boolean);

  for (const candidate of PREFERRED_RECORDING_MIME_TYPES) {
    if (!MediaRecorderCtor.isTypeSupported(candidate)) continue;
    if (normalizedFormats.length === 0) return candidate;
    const lowerCandidate = candidate.toLowerCase();
    const baseCandidate = lowerCandidate.split(';')[0];
    const matched = normalizedFormats.some(
      (fmt) => fmt === lowerCandidate || fmt.split(';')[0] === baseCandidate,
    );
    if (matched) return candidate;
  }

  for (const fmt of normalizedFormats) {
    if (MediaRecorderCtor.isTypeSupported(fmt)) {
      return fmt;
    }
  }
  return '';
}

function stopMediaStream(stream) {
  if (!stream || typeof stream.getTracks !== 'function') return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track?.stop?.();
      } catch {
        // Ignore already-stopped track errors.
      }
    });
  } catch {
    // Ignore host stream teardown errors.
  }
}

function detachRecognitionHandlers(rec) {
  if (!rec) return;
  rec.onresult = null;
  rec.onnomatch = null;
  rec.onerror = null;
  rec.onend = null;
}

function detachSessionHandlers(session) {
  if (!session) return;
  session.onresult = null;
  session.onerror = null;
  session.onend = null;
}

export class VoiceListenController {
  constructor(options = {}) {
    this.env = options.env || globalThis;
    this.speechModule = options.speechModule || null;
    this.maxDurationMs = Number(options.maxDurationMs) || MAX_LISTEN_DURATION_MS;
    this.finalizeGraceMs = Number(options.finalizeGraceMs) > 0
      ? Number(options.finalizeGraceMs)
      : FINALIZE_GRACE_MS;
    this.onStateChange = options.onStateChange || null;
    this.onTranscript = options.onTranscript || null;
    this.onError = options.onError || null;
    this.logger = options.logger !== undefined ? options.logger : console;

    this.recognition = null;
    this.recognitionState = null;
    this.finalizingRecognition = null;
    this.finalizingState = null;
    this.activeSession = null;
    this.listening = false;
    this.stopTimer = null;
    this.finalizeTimer = null;
    this.sessionToken = 0;
    this.preferSessionFallback = false;
  }

  getDirectRecognitionCtor() {
    const ctor = this.speechModule?.SpeechRecognition
      || this.env?.SpeechRecognition
      || this.env?.webkitSpeechRecognition;
    return typeof ctor === 'function' ? ctor : null;
  }

  getSessionRecognitionCtor() {
    const ctor = this.speechModule?.SpeechRecognitionSession
      || this.env?.SpeechRecognitionSession;
    return typeof ctor === 'function' ? ctor : null;
  }

  getMediaDevices() {
    const mediaDevices = this.env?.navigator?.mediaDevices || null;
    return mediaDevices && typeof mediaDevices.getUserMedia === 'function'
      ? mediaDevices
      : null;
  }

  getMediaRecorderCtor() {
    const ctor = this.env?.MediaRecorder;
    return typeof ctor === 'function' ? ctor : null;
  }

  getPermissionsApi() {
    const perms = this.env?.navigator?.permissions || null;
    return perms && typeof perms.query === 'function' ? perms : null;
  }

  hasDirectRecognition() {
    return Boolean(this.getDirectRecognitionCtor());
  }

  hasSessionRecognition() {
    return Boolean(
      this.getSessionRecognitionCtor()
      && this.getMediaDevices()
      && this.getMediaRecorderCtor(),
    );
  }

  isSupported() {
    return this.hasDirectRecognition() || this.hasSessionRecognition();
  }

  isBusy() {
    return Boolean(
      this.listening
      || this.recognition
      || this.finalizingRecognition
      || this.activeSession,
    );
  }

  setListening(next) {
    const value = Boolean(next);
    if (this.listening === value) return;
    this.listening = value;
    this.onStateChange?.(value);
  }

  clearStopTimer() {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }

  clearFinalizeTimer() {
    if (this.finalizeTimer) {
      clearTimeout(this.finalizeTimer);
      this.finalizeTimer = null;
    }
  }

  clearTimers() {
    this.clearStopTimer();
    this.clearFinalizeTimer();
  }

  reportError(code, detail = '') {
    const message = formatVoiceListenError(code, detail);
    if (code === 'no-speech' || code === 'nomatch' || code === 'empty') {
      this.logger?.warn?.('[PerseusVoyage][Voice]', code, detail || '');
    } else {
      this.logger?.error?.('[PerseusVoyage][Voice]', code, detail || '');
    }
    this.onError?.(message, code);
  }

  teardownDirectInstance(rec, mode = 'abort') {
    if (!rec) return;
    detachRecognitionHandlers(rec);
    try {
      if (mode === 'abort' && typeof rec.abort === 'function') {
        rec.abort();
      } else if (typeof rec.stop === 'function') {
        rec.stop();
      }
    } catch {
      // Ignore host stop/abort state errors.
    }
  }

  abortAllInternal() {
    this.sessionToken += 1;
    this.clearTimers();

    const activeRec = this.recognition;
    const finalizingRec = this.finalizingRecognition;
    if (this.recognitionState) this.recognitionState.settled = true;
    if (this.finalizingState) this.finalizingState.settled = true;
    this.recognition = null;
    this.recognitionState = null;
    this.finalizingRecognition = null;
    this.finalizingState = null;

    this.teardownDirectInstance(activeRec, 'abort');
    if (finalizingRec && finalizingRec !== activeRec) {
      this.teardownDirectInstance(finalizingRec, 'abort');
    }

    const sessionState = this.activeSession;
    this.activeSession = null;
    if (sessionState) {
      this.abortSessionState(sessionState);
    }

    this.setListening(false);
  }

  abortSessionState(state) {
    if (!state) return;
    state.aborted = true;
    state.settled = true;
    if (state.recorderStopTimer) {
      clearTimeout(state.recorderStopTimer);
      state.recorderStopTimer = null;
    }
    detachSessionHandlers(state.session);
    if (state.recorder) {
      state.recorder.ondataavailable = null;
      state.recorder.onstop = null;
      state.recorder.onerror = null;
      try {
        if (state.recorder.state !== 'inactive' && typeof state.recorder.stop === 'function') {
          state.recorder.stop();
        }
      } catch {
        // Ignore recorder stop errors on abort.
      }
      state.recorder = null;
    }
    stopMediaStream(state.stream);
    state.stream = null;
    if (state.writer && !state.writerClosed) {
      state.writerClosed = true;
      try {
        const result = typeof state.writer.abort === 'function'
          ? state.writer.abort()
          : state.writer.close?.();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {
        // Ignore writer abort errors.
      }
    }
    state.writer = null;
    if (state.session) {
      try {
        if (typeof state.session.abort === 'function') {
          state.session.abort();
        } else if (typeof state.session.stop === 'function') {
          state.session.stop();
        }
      } catch {
        // Ignore session teardown errors.
      }
      state.session = null;
    }
  }

  armStopTimer(token) {
    this.clearStopTimer();
    const timer = setTimeout(() => {
      if (token !== this.sessionToken) return;
      this.stopTimer = null;
      this.stop({ reason: 'timeout' });
    }, this.maxDurationMs);
    timer?.unref?.();
    this.stopTimer = timer;
  }

  armFinalizeTimer(token, onExpire) {
    this.clearFinalizeTimer();
    const timer = setTimeout(() => {
      if (token !== this.sessionToken) return;
      this.finalizeTimer = null;
      onExpire();
    }, this.finalizeGraceMs);
    timer?.unref?.();
    this.finalizeTimer = timer;
  }

  startDirectRecognition(options = {}) {
    const Ctor = this.getDirectRecognitionCtor();
    if (!Ctor) return { ok: false, canFallback: this.hasSessionRecognition(), code: 'unsupported' };

    const token = options.token ?? (this.sessionToken += 1);
    const lang = options.lang !== undefined ? options.lang : 'zh-CN';
    const retriedDefaultLang = Boolean(options.retriedDefaultLang);
    const allowFallback = options.allowFallback !== false;

    const state = {
      token,
      settled: false,
      stopRequested: false,
      stopReason: '',
      lastInterim: '',
    };

    const finishDirect = (rec, mode) => {
      this.clearTimers();
      if (this.recognition === rec) {
        this.recognition = null;
        this.recognitionState = null;
      }
      if (this.finalizingRecognition === rec) {
        this.finalizingRecognition = null;
        this.finalizingState = null;
      }
      if (mode === 'none') {
        detachRecognitionHandlers(rec);
      } else {
        this.teardownDirectInstance(rec, mode);
      }
      this.setListening(false);
    };

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        if (state.settled || token !== this.sessionToken) return;
        const parsed = extractRecognitionResult(event);
        if (!parsed.isFinal) {
          if (parsed.transcript) {
            state.lastInterim = parsed.transcript;
          }
          return;
        }
        const transcript = parsed.transcript || state.lastInterim;
        if (!transcript) {
          if (state.stopRequested) return;
          state.settled = true;
          finishDirect(rec, 'stop');
          this.reportError('empty');
          return;
        }
        state.settled = true;
        finishDirect(rec, state.stopRequested ? 'none' : 'stop');
        this.onTranscript?.(transcript);
      };

      rec.onnomatch = () => {
        if (state.settled || token !== this.sessionToken) return;
        state.settled = true;
        finishDirect(rec, state.stopRequested ? 'none' : 'stop');
        this.reportError('nomatch');
      };

      rec.onerror = (event) => {
        if (state.settled || token !== this.sessionToken) return;
        const code = String(event?.error || 'error');
        const detail = String(event?.message || '');
        const lower = code.toLowerCase();

        // Retry once with host default language when explicit zh-CN is rejected
        if (lower === 'language-not-supported' && !retriedDefaultLang && lang !== '') {
          state.settled = true;
          this.teardownDirectInstance(rec, 'abort');
          if (this.recognition === rec) {
            this.recognition = null;
            this.recognitionState = null;
          }
          if (this.finalizingRecognition === rec) {
            this.finalizingRecognition = null;
            this.finalizingState = null;
          }
          const retry = this.startDirectRecognition({
            token,
            lang: '',
            retriedDefaultLang: true,
            allowFallback,
          });
          if (retry.ok) return;
        }

        // Automatically fall back to SpeechRecognitionSession + MediaRecorder when direct SpeechRecognition is blocked/unsupported
        const fallbackEligible = (
          lower === 'service-not-allowed'
          || lower === 'not-supported'
          || lower === 'audio-capture'
          || lower === 'invalidstateerror'
        );
        if (allowFallback && fallbackEligible && this.hasSessionRecognition()) {
          state.settled = true;
          this.clearTimers();
          this.teardownDirectInstance(rec, 'abort');
          if (this.recognition === rec) {
            this.recognition = null;
            this.recognitionState = null;
          }
          if (this.finalizingRecognition === rec) {
            this.finalizingRecognition = null;
            this.finalizingState = null;
          }
          if (lower === 'service-not-allowed' || lower === 'not-supported') {
            this.preferSessionFallback = true;
          }
          this.logger?.warn?.('[PerseusVoyage][Voice] SpeechRecognition failed, falling back to SpeechRecognitionSession:', code, detail);
          this.startSessionRecognition({ token: this.sessionToken + 1 });
          return;
        }

        state.settled = true;
        finishDirect(rec, 'abort');
        this.reportError(code, detail);
      };

      rec.onend = () => {
        if (state.settled || token !== this.sessionToken) return;
        state.settled = true;
        finishDirect(rec, 'none');
        if (state.lastInterim) {
          this.onTranscript?.(state.lastInterim);
          return;
        }
        if (state.stopReason !== 'manual') {
          this.reportError('no-speech');
        }
      };

      this.recognition = rec;
      this.recognitionState = state;
      this.setListening(true);
      this.armStopTimer(token);
      rec.start();
      return { ok: true };
    } catch (error) {
      state.settled = true;
      const code = String(error?.name || 'start-failed');
      const detail = String(error?.message || '');
      const lower = code.toLowerCase();
      this.clearTimers();
      this.teardownDirectInstance(this.recognition, 'abort');
      this.recognition = null;
      this.recognitionState = null;
      this.setListening(false);
      if (allowFallback && lower !== 'notallowederror' && this.hasSessionRecognition()) {
        if (lower === 'notsupportederror') {
          this.preferSessionFallback = true;
        }
        this.logger?.warn?.('[PerseusVoyage][Voice] SpeechRecognition.start() threw, falling back to SpeechRecognitionSession:', code, detail);
        return { ok: false, canFallback: true, code, detail };
      }
      this.reportError(code, detail);
      return { ok: false, canFallback: false, code, detail };
    }
  }

  startSessionRecognition(options = {}) {
    const SessionCtor = this.getSessionRecognitionCtor();
    const mediaDevices = this.getMediaDevices();
    const MediaRecorderCtor = this.getMediaRecorderCtor();
    if (!SessionCtor || !mediaDevices || !MediaRecorderCtor) {
      this.reportError('unsupported');
      return false;
    }

    const token = options.token ?? (this.sessionToken += 1);
    this.sessionToken = token;

    const state = {
      token,
      aborted: false,
      settled: false,
      stopRequested: false,
      stopReason: '',
      writerClosed: false,
      lastInterim: '',
      stream: null,
      recorder: null,
      session: null,
      writer: null,
      writeQueue: Promise.resolve(),
      recorderStopTimer: null,
    };

    this.activeSession = state;
    this.setListening(true);
    this.armStopTimer(token);

    const finalizeCleanup = () => {
      this.clearTimers();
      if (state.recorderStopTimer) {
        clearTimeout(state.recorderStopTimer);
        state.recorderStopTimer = null;
      }
      detachSessionHandlers(state.session);
      stopMediaStream(state.stream);
      state.stream = null;
      state.recorder = null;
      state.writer = null;
      state.session = null;
      if (this.activeSession === state) {
        this.activeSession = null;
      }
      this.setListening(false);
    };

    const failSession = (code, detail = '') => {
      if (state.settled || state.aborted || token !== this.sessionToken) return;
      state.settled = true;
      this.clearTimers();
      this.abortSessionState(state);
      if (this.activeSession === state) {
        this.activeSession = null;
      }
      this.setListening(false);
      this.reportError(code, detail);
    };

    const isStoppedOrCancelled = () => (
      state.aborted || state.stopRequested || token !== this.sessionToken
    );

    const run = async () => {
      const permissionsApi = this.getPermissionsApi();
      if (permissionsApi) {
        try {
          const permStatus = await permissionsApi.query({ name: 'microphone' });
          if (isStoppedOrCancelled()) {
            finalizeCleanup();
            return;
          }
          if (permStatus?.state === 'denied') {
            failSession('not-allowed', 'microphone permission denied');
            return;
          }
        } catch {
          // Some runtimes do not support permissions.query({ name: 'microphone' }).
        }
      }

      let capabilities = {};
      if (typeof SessionCtor.getCapabilities === 'function') {
        capabilities = (await SessionCtor.getCapabilities()) || {};
        if (isStoppedOrCancelled()) {
          finalizeCleanup();
          return;
        }
      }

      const mimeType = selectSupportedRecordingMimeType(MediaRecorderCtor, capabilities);
      if (!mimeType) {
        failSession('format-unsupported');
        return;
      }

      let stream = null;
      try {
        stream = await mediaDevices.getUserMedia({
          audio: {
            captureSource: 'microphone',
            microphoneMode: 'wearer',
          },
        });
      } catch (err) {
        if (err?.name === 'OverconstrainedError' || err?.name === 'TypeError') {
          stream = await mediaDevices.getUserMedia({ audio: true });
        } else {
          throw err;
        }
      }

      if (isStoppedOrCancelled()) {
        stopMediaStream(stream);
        finalizeCleanup();
        return;
      }
      state.stream = stream;

      const sessionOpts = {
        lang: 'zh-CN',
        interimResults: Boolean(capabilities?.interimResults),
        maxAlternatives: 1,
        audio: { mimeType },
      };
      if (capabilities?.phrases) {
        sessionOpts.phrases = VOICE_HOTWORD_PHRASES;
      }

      const session = new SessionCtor(sessionOpts);
      const writer = session.audio.getWriter();
      const recorder = new MediaRecorderCtor(stream, { mimeType });

      state.session = session;
      state.writer = writer;
      state.recorder = recorder;

      session.onresult = (event) => {
        if (state.settled || state.aborted || token !== this.sessionToken) return;
        const parsed = extractRecognitionResult(event);
        if (!parsed.isFinal) {
          if (parsed.transcript) state.lastInterim = parsed.transcript;
          return;
        }
        const transcript = parsed.transcript || state.lastInterim;
        if (!transcript) return;
        state.settled = true;
        this.clearTimers();
        detachSessionHandlers(session);
        this.setListening(false);
        this.stopSessionCaptureOnly(state).finally(() => {
          finalizeCleanup();
        });
        this.onTranscript?.(transcript);
      };

      session.onerror = (event) => {
        const code = String(event?.error || 'session-error');
        const detail = String(event?.message || '');
        failSession(code, detail);
      };

      session.onend = () => {
        if (state.settled || state.aborted || token !== this.sessionToken) return;
        state.settled = true;
        finalizeCleanup();
        if (state.lastInterim) {
          this.onTranscript?.(state.lastInterim);
          return;
        }
        if (state.stopReason !== 'manual') {
          this.reportError('no-speech');
        }
      };

      recorder.ondataavailable = (event) => {
        const chunk = event?.data;
        if (!chunk || chunk.size === 0) return;
        if (state.aborted || state.writerClosed) return;
        state.writeQueue = state.writeQueue
          .then(() => {
            if (state.aborted || state.writerClosed) return undefined;
            return writer.write(chunk);
          })
          .catch((err) => {
            failSession(err?.name || 'write-error', err?.message || '');
          });
      };

      recorder.onerror = (event) => {
        const errObj = event?.error || event;
        failSession(errObj?.name || 'audio-capture', errObj?.message || '');
      };

      recorder.start(RECORDER_TIMESLICE_MS);
    };

    run().catch((err) => {
      failSession(err?.name || 'session-start-failed', err?.message || '');
    });

    return true;
  }

  async stopSessionCaptureOnly(state) {
    if (!state) return;
    const recorder = state.recorder;
    state.recorder = null;

    if (recorder && recorder.state !== 'inactive' && typeof recorder.stop === 'function') {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          if (state.recorderStopTimer) {
            clearTimeout(state.recorderStopTimer);
            state.recorderStopTimer = null;
          }
          recorder.onstop = null;
          resolve();
        };
        recorder.onstop = finish;
        const timer = setTimeout(finish, RECORDER_STOP_TIMEOUT_MS);
        timer?.unref?.();
        state.recorderStopTimer = timer;
        try {
          recorder.stop();
        } catch {
          finish();
        }
      });
    }

    stopMediaStream(state.stream);
    state.stream = null;

    try {
      await state.writeQueue;
    } catch {
      // Handled inside writeQueue catch.
    }

    if (state.writer && !state.writerClosed) {
      state.writerClosed = true;
      try {
        await state.writer.close();
      } catch {
        // Ignore writer close errors when already aborted/closed.
      }
    }
  }

  start() {
    if (this.listening) {
      this.stop({ reason: 'manual' });
      return false;
    }

    // Abort any lingering previous finalizing instance to avoid InvalidStateError overlap
    if (this.finalizingRecognition || this.activeSession) {
      this.abortAllInternal();
    }

    if (!this.isSupported()) {
      this.reportError('unsupported');
      return false;
    }

    if (this.preferSessionFallback && this.hasSessionRecognition()) {
      return this.startSessionRecognition();
    }

    if (this.hasDirectRecognition()) {
      const direct = this.startDirectRecognition();
      if (direct.ok) return true;
      if (direct.canFallback && this.hasSessionRecognition()) {
        return this.startSessionRecognition();
      }
      return false;
    }

    if (this.hasSessionRecognition()) {
      return this.startSessionRecognition();
    }

    this.reportError('unsupported');
    return false;
  }

  stop(options = {}) {
    const reason = options?.reason || 'manual';
    this.clearStopTimer();

    // Tier 1: Graceful stop — keep rec.onresult / onend alive so host finalizes pending transcript!
    if (this.recognition && this.recognitionState) {
      const rec = this.recognition;
      const state = this.recognitionState;
      this.recognition = null;
      this.recognitionState = null;
      this.finalizingRecognition = rec;
      this.finalizingState = state;
      state.stopRequested = true;
      state.stopReason = reason;
      this.setListening(false);

      const token = state.token;
      this.armFinalizeTimer(token, () => {
        if (state.settled || token !== this.sessionToken) return;
        state.settled = true;
        this.teardownDirectInstance(rec, 'abort');
        if (this.finalizingRecognition === rec) {
          this.finalizingRecognition = null;
          this.finalizingState = null;
        }
        if (state.lastInterim) {
          this.onTranscript?.(state.lastInterim);
        } else if (reason !== 'manual') {
          this.reportError('no-speech');
        }
      });

      try {
        if (typeof rec.stop === 'function') {
          rec.stop();
        }
      } catch {
        // Ignore stop error if host already finalized.
      }
      return;
    }

    // Tier 2: Graceful stop — flush final MediaRecorder chunk, stop mic tracks, close writer, wait for final result!
    if (this.activeSession && !this.activeSession.stopRequested) {
      const state = this.activeSession;
      const token = state.token;
      state.stopRequested = true;
      state.stopReason = reason;
      this.setListening(false);

      this.armFinalizeTimer(token, () => {
        if (state.settled || state.aborted || token !== this.sessionToken) return;
        state.settled = true;
        this.abortSessionState(state);
        if (this.activeSession === state) {
          this.activeSession = null;
        }
        if (state.lastInterim) {
          this.onTranscript?.(state.lastInterim);
        } else if (reason !== 'manual') {
          this.reportError('no-speech');
        }
      });

      void this.stopSessionCaptureOnly(state);
      return;
    }

    this.setListening(false);
  }

  abort() {
    this.abortAllInternal();
  }
}
