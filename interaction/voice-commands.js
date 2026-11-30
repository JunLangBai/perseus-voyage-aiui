// Unified Voice Intent Parser & On-Demand SpeechRecognition Session Controller (v2.0)
// Shared by Page onVoiceWakeup(event) and on-demand SpeechRecognition (RECORD_AUDIO, <= 6s auto-stop).

import { PLANETS } from '../game/content.js';

export const MAX_LISTEN_DURATION_MS = 6000;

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
  if (normalized.includes('菜单') || normalized.includes('设置')) {
    return { type: 'nav-menu', raw: rawText };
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

export class VoiceListenController {
  constructor(options = {}) {
    this.env = options.env || globalThis;
    this.maxDurationMs = Number(options.maxDurationMs) || MAX_LISTEN_DURATION_MS;
    this.onStateChange = options.onStateChange || null;
    this.onTranscript = options.onTranscript || null;
    this.onError = options.onError || null;
    this.recognition = null;
    this.listening = false;
    this.stopTimer = null;
  }

  isSupported() {
    const Ctor = this.env?.SpeechRecognition || this.env?.webkitSpeechRecognition;
    return typeof Ctor === 'function';
  }

  setListening(next) {
    const value = Boolean(next);
    if (this.listening === value) return;
    this.listening = value;
    this.onStateChange?.(value);
  }

  clearTimer() {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }

  cleanupRecognition(mode = 'stop') {
    this.clearTimer();
    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      rec.onresult = null;
      rec.onnomatch = null;
      rec.onerror = null;
      rec.onend = null;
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
    this.setListening(false);
  }

  start() {
    if (this.listening) {
      this.stop();
      return false;
    }
    const Ctor = this.env?.SpeechRecognition || this.env?.webkitSpeechRecognition;
    if (typeof Ctor !== 'function') {
      this.onError?.('语音监听不可用，请使用镜腿或唤醒词。', 'unsupported');
      return false;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'zh-CN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        let transcript = '';
        try {
          const idx = Number.isInteger(event?.resultIndex) ? event.resultIndex : 0;
          transcript = event?.results?.[idx]?.[0]?.transcript
            || event?.results?.[0]?.[0]?.transcript
            || '';
        } catch {
          transcript = '';
        }
        this.cleanupRecognition('stop');
        if (transcript) {
          this.onTranscript?.(transcript);
        } else {
          this.onError?.('未识别到语音指令，请重试或使用镜腿。', 'empty');
        }
      };

      rec.onnomatch = () => {
        this.cleanupRecognition('stop');
        this.onError?.('未匹配到语音指令，请重试或使用镜腿。', 'nomatch');
      };

      rec.onerror = (event) => {
        const code = event?.error || 'error';
        this.cleanupRecognition('abort');
        const message = (code === 'not-allowed' || code === 'service-not-allowed')
          ? '未授予麦克风权限，请使用镜腿或唤醒词。'
          : '语音监听不可用，请使用镜腿或唤醒词。';
        this.onError?.(message, code);
      };

      rec.onend = () => {
        this.cleanupRecognition('stop');
      };

      this.recognition = rec;
      this.setListening(true);
      this.stopTimer = setTimeout(() => {
        this.stop();
      }, this.maxDurationMs);
      rec.start();
      return true;
    } catch (error) {
      this.cleanupRecognition('abort');
      this.onError?.('语音监听不可用，请使用镜腿或唤醒词。', error?.name || 'start-failed');
      return false;
    }
  }

  stop() {
    this.cleanupRecognition('stop');
  }

  abort() {
    this.cleanupRecognition('abort');
  }
}
