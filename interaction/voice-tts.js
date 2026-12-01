// Layered TTS Speech Controller for Rokid AIUI & Browser Preview (v2.1)
// Follows AIUI references/apis/ai.md strictly:
// - Short P0/P2 announcements use speechSynthesis.speak(utterance, 'enqueue') by default so
//   consecutive announcements play completely without cutting each other off.
// - Interruptible P1 long reading (tutorial / mail detail) uses speechSynthesis.synthesize() + SpeechAudioPlayer
//   because AIUI does not expose speechSynthesis.cancel(). Crucially, task.finished signals synthesis
//   completion (much earlier than audio playback end), so player.destroy() is deferred until actual
//   playback completion or explicit stopLongPlayback().
// - Native Rokid AIUI strictly keeps default rate = 1 (some Rokid speech services reject non-default rate)
//   and retries automatically with bare default utterance (voice = null, rate = 1) -> speak() fallback if a
//   voice ID or synthesis task errors synchronously or asynchronously before playback starts.
// - Browser Web Speech preview prefers local offline voices (localService === true, e.g. Yaoyao/Huihui)
//   so blocked/failing cloud voices (Google / Online Neural) never silence playback, with automatic fallback.

import { MAINTENANCE_OVERDUE_TTS, TTS_VOICES } from '../game/content.js';

export const OVERDUE_ALERT_COOLDOWN_MS = 60 * 1000;
export const DUPLICATE_P2_COOLDOWN_MS = 2200;
export const AIUI_TTS_RATE = 1;
export const DEFAULT_TTS_RATE = 1.25;
export const TUTORIAL_TTS_RATE = 1.35;
const PLAYBACK_POLL_MS = 250;
const FALLBACK_CHAR_DURATION_SEC = 0.35;
const FALLBACK_END_BUFFER_MS = 3000;

const PREFERRED_LOCAL_BROWSER_ZH_FEMALE_VOICES = Object.freeze([
  'yaoyao',
  'tingting',
  'meijia',
  'yating',
  'hanhan',
  'xiaoxiao',
  'xiaoyi',
  'xiaohan',
  'xiaomo',
  'xiaoxuan',
  'xiaorui',
  'huihui',
]);

function getSpeechApis(env = globalThis) {
  const synth = env?.speechSynthesis || null;
  const Utterance = env?.SpeechSynthesisUtterance || null;
  const AudioPlayer = env?.SpeechAudioPlayer || null;
  return { synth, Utterance, AudioPlayer };
}

function normalizeRate(rawRate, defaultRate = DEFAULT_TTS_RATE) {
  const num = Number(rawRate);
  if (!Number.isFinite(num) || num <= 0) return defaultRate;
  return Math.max(0.5, Math.min(2.0, num));
}

function pickBrowserVoice(synth, voiceHint = null) {
  if (!synth || typeof synth.getVoices !== 'function') return null;
  let voices = [];
  try {
    voices = synth.getVoices() || [];
  } catch {
    return null;
  }
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const zhVoices = voices.filter((v) => /^zh/i.test(String(v?.lang || '')));
  if (zhVoices.length === 0) return null;

  // Strongly prefer localService === true voices so blocked/unreachable cloud TTS
  // (e.g. Google 普通话 in China or offline/throttled Edge Online Neural voices) never causes total silence.
  const localZhVoices = zhVoices.filter((v) => v?.localService === true);
  if (localZhVoices.length === 0) {
    // Returning null lets the browser use its built-in OS default voice safely.
    return null;
  }

  const isMaleHint = typeof voiceHint === 'string' && voiceHint.startsWith('male-');
  if (isMaleHint) {
    const male = localZhVoices.find((v) => /kangkang|yunxi|yunyang|yunjian|male/i.test(String(v?.name || '')));
    if (male) return male;
  }

  for (const token of PREFERRED_LOCAL_BROWSER_ZH_FEMALE_VOICES) {
    const hit = localZhVoices.find((v) => String(v?.name || '').toLowerCase().includes(token));
    if (hit) return hit;
  }

  const nonMale = localZhVoices.find((v) => !/kangkang|yunxi|yunyang|yunjian|male/i.test(String(v?.name || '')));
  return nonMale || localZhVoices[0] || null;
}

function createUtterance(Utterance, text, voiceId = null, options = {}) {
  const utterance = new Utterance(text);
  if (options.bare) {
    try {
      utterance.voice = null;
    } catch {
      // Keep runtime default voice.
    }
    return utterance;
  }
  utterance.lang = 'zh-CN';
  utterance.rate = normalizeRate(options.rate, options.defaultRate ?? AIUI_TTS_RATE);
  utterance.pitch = Number.isFinite(Number(options.pitch)) ? Number(options.pitch) : 1;
  utterance.volume = 1;
  if (voiceId) {
    try {
      utterance.voice = voiceId;
    } catch {
      utterance.voice = null;
    }
  } else {
    utterance.voice = null;
  }
  return utterance;
}

function normalizeDurationSeconds(rawDuration, textLength = 0) {
  const value = Number(rawDuration);
  if (!Number.isFinite(value) || value <= 0) return null;
  // Some runtimes report milliseconds instead of seconds; convert conservatively when clearly ms.
  const maxPlausibleSeconds = Math.max(120, textLength * 2);
  if (value > maxPlausibleSeconds) {
    return value / 1000;
  }
  return value;
}

function readFirstFiniteNumber(...values) {
  for (const raw of values) {
    if (raw === null || raw === undefined || raw === '') continue;
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function readFirstPositiveDuration(textLength, ...values) {
  for (const raw of values) {
    const normalized = normalizeDurationSeconds(raw, textLength);
    if (normalized !== null) return normalized;
  }
  return null;
}

function readFirstBoolean(...values) {
  for (const raw of values) {
    if (typeof raw === 'boolean') return raw;
  }
  return null;
}

function addTargetListener(target, type, listener) {
  if (!target || typeof target.addEventListener !== 'function') return null;
  try {
    target.addEventListener(type, listener);
    return () => {
      try {
        target.removeEventListener?.(type, listener);
      } catch {
        // Ignore host listener teardown errors.
      }
    };
  } catch {
    return null;
  }
}

export class VoiceTtsController {
  constructor(options = {}) {
    this.env = options.env || globalThis;
    this.getMode = options.getMode || (() => 'critical');
    this.onSpeakingChange = options.onSpeakingChange || null;
    this.pollIntervalMs = Number(options.pollIntervalMs) > 0
      ? Number(options.pollIntervalMs)
      : PLAYBACK_POLL_MS;
    this.speaking = false;
    this.activeTask = null;
    this.activePlayer = null;
    this.activeUtterance = null;
    this.pendingUtterances = new Set();
    this.unsupportedVoiceIds = new Set();
    this.pendingAutoplayReplay = null;
    this.playbackMonitorTimer = null;
    this.playbackListenerCleanups = [];
    this.playbackToken = 0;
    this.lastOverdueAlertAt = 0;
    this.lastP2Text = '';
    this.lastP2At = 0;
  }

  setSpeaking(next) {
    const value = Boolean(next);
    if (this.speaking === value) return;
    this.speaking = value;
    this.onSpeakingChange?.(value);
  }

  clearPlaybackMonitor() {
    if (this.playbackMonitorTimer) {
      clearInterval(this.playbackMonitorTimer);
      this.playbackMonitorTimer = null;
    }
  }

  clearPlaybackListeners() {
    const cleanups = this.playbackListenerCleanups;
    this.playbackListenerCleanups = [];
    for (const dispose of cleanups) {
      try {
        dispose?.();
      } catch {
        // Ignore listener disposal errors.
      }
    }
  }

  isAvailable() {
    const { synth, Utterance } = getSpeechApis(this.env);
    return Boolean(synth && typeof synth.speak === 'function' && typeof Utterance === 'function');
  }

  supportsInterruptiblePlayer() {
    const { synth, Utterance, AudioPlayer } = getSpeechApis(this.env);
    return Boolean(
      synth
      && typeof synth.synthesize === 'function'
      && typeof Utterance === 'function'
      && typeof AudioPlayer === 'function',
    );
  }

  isBrowserWebSpeech() {
    const { synth } = getSpeechApis(this.env);
    return Boolean(
      synth
      && !this.supportsInterruptiblePlayer()
      && (typeof synth.getVoices === 'function' || typeof synth.cancel === 'function'),
    );
  }

  shouldSpeak(priority, options = {}) {
    const mode = this.getMode?.() || 'critical';
    if (mode === 'off') return false;
    if (priority === 0) return true;
    if (priority === 1) {
      if (options.manual) return true;
      return mode === 'full';
    }
    if (priority === 2) {
      if (options.fromVoiceCommand) return true;
      return mode === 'full';
    }
    // P3 (10s auto-harvest, 60s ticker, ordinary focus changes) stays silent
    return false;
  }

  retryPendingAutoplay() {
    const pending = this.pendingAutoplayReplay;
    if (!pending || this.speaking) return false;
    this.pendingAutoplayReplay = null;
    this.speakInterruptible(pending.text, pending.options);
    return true;
  }

  stopLongPlayback(options = {}) {
    const forceCancel = Boolean(options.forceCancel);
    const wasSpeakingLong = this.speaking
      || Boolean(this.activePlayer || this.activeTask || this.activeUtterance);

    this.pendingAutoplayReplay = null;
    this.playbackToken += 1;
    this.clearPlaybackMonitor();
    this.clearPlaybackListeners();

    const player = this.activePlayer;
    const task = this.activeTask;
    this.activePlayer = null;
    this.activeTask = null;
    this.activeUtterance = null;

    if (player) {
      try {
        player.stop?.();
      } catch {
        // Ignore host playback teardown errors.
      }
      try {
        player.destroy?.();
      } catch {
        // Ignore host playback teardown errors.
      }
    }
    if (task) {
      try {
        task.abort?.();
      } catch {
        // Ignore already-completed synthesis tasks.
      }
    }

    // Browser Web Speech fallback supports cancel(); AIUI does not expose cancel().
    // Only cancel when actually interrupting active long narration or shutting down (stopAll),
    // so navigating away from result/travel does not cut off P0 battle/departure announcements.
    const { synth } = getSpeechApis(this.env);
    if (
      (forceCancel || wasSpeakingLong)
      && !this.supportsInterruptiblePlayer()
      && synth
      && typeof synth.cancel === 'function'
    ) {
      try {
        synth.cancel();
      } catch {
        // Ignore browser cancel errors.
      }
    }
    if (forceCancel) {
      this.pendingUtterances.clear();
    }

    this.setSpeaking(false);
  }

  stopAll() {
    this.stopLongPlayback({ forceCancel: true });
  }

  speakAiuiDirect(synth, Utterance, cleanText, selectedVoice, speakMode) {
    const callSpeak = (utterance) => {
      try {
        synth.speak(utterance, speakMode);
      } catch (err) {
        if (speakMode !== undefined) {
          synth.speak(utterance);
          return;
        }
        throw err;
      }
    };

    const effectiveVoice = selectedVoice && !this.unsupportedVoiceIds.has(selectedVoice)
      ? selectedVoice
      : null;

    if (effectiveVoice) {
      try {
        const utterance = createUtterance(Utterance, cleanText, effectiveVoice, {
          rate: AIUI_TTS_RATE,
          defaultRate: AIUI_TTS_RATE,
        });
        callSpeak(utterance);
        return { ok: true, voice: effectiveVoice, mode: speakMode };
      } catch {
        this.unsupportedVoiceIds.add(effectiveVoice);
      }
    }

    try {
      const bareUtterance = createUtterance(Utterance, cleanText, null, { bare: true });
      callSpeak(bareUtterance);
      return { ok: true, voice: null, mode: speakMode };
    } catch {
      return { ok: false, reason: 'speak-error' };
    }
  }

  speakImmediate(priority, text, options = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return { ok: false, reason: 'empty' };
    if (!this.shouldSpeak(priority, options)) return { ok: false, reason: 'muted-by-mode' };

    const { synth, Utterance } = getSpeechApis(this.env);
    if (!synth || typeof synth.speak !== 'function' || typeof Utterance !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }

    const now = Number.isFinite(options.now) ? options.now : Date.now();
    // Avoid queue pile-up during rapid repeatable actions (e.g. gaze-hold build/repair) without cutting active audio.
    if (
      priority === 2
      && !options.interrupt
      && cleanText === this.lastP2Text
      && this.lastP2At
      && now - this.lastP2At < DUPLICATE_P2_COOLDOWN_MS
    ) {
      return { ok: false, reason: 'deduped' };
    }

    // Higher-priority P0 alerts interrupt any active P1 long narration unless caller opts out
    if (priority === 0 && options.interruptLong !== false) {
      this.stopLongPlayback();
    }

    const voiceId = options.voice !== undefined ? options.voice : TTS_VOICES.default;
    const speakMode = options.interrupt ? 'immediate' : 'enqueue';
    const recordSuccess = (usedVoice) => {
      if (priority === 2) {
        this.lastP2Text = cleanText;
        this.lastP2At = now;
      }
      return { ok: true, voice: usedVoice, mode: speakMode };
    };

    // Native Rokid AIUI path: strictly keep rate = 1 for maximum TTS backend compatibility
    if (!this.isBrowserWebSpeech()) {
      const aiuiResult = this.speakAiuiDirect(synth, Utterance, cleanText, voiceId, speakMode);
      if (!aiuiResult.ok) return aiuiResult;
      return recordSuccess(aiuiResult.voice);
    }

    // Browser Web Speech preview path: local offline voice first + automatic fallback on error
    const rate = normalizeRate(options.rate, DEFAULT_TTS_RATE);
    const speakBrowser = (selectedVoice, selectedRate, allowFallback) => {
      const utterance = createUtterance(Utterance, cleanText, selectedVoice, {
        rate: selectedRate,
        defaultRate: DEFAULT_TTS_RATE,
        pitch: options.pitch,
      });
      if (options.interrupt && typeof synth.cancel === 'function') {
        try {
          synth.cancel();
          this.pendingUtterances.clear();
        } catch {
          // Ignore cancel errors in browser preview.
        }
      }
      if (synth.paused && typeof synth.resume === 'function') {
        try {
          synth.resume();
        } catch {
          // Ignore browser resume errors.
        }
      }
      // Keep strong reference until onend/onerror to prevent browser GC from truncating speech.
      this.pendingUtterances.add(utterance);
      const release = () => {
        this.pendingUtterances.delete(utterance);
      };
      utterance.onend = release;
      utterance.onerror = (event) => {
        release();
        const errCode = String(event?.error || '').toLowerCase();
        if (
          allowFallback
          && errCode !== 'canceled'
          && errCode !== 'interrupted'
          && errCode !== 'not-allowed'
          && (selectedVoice !== null || selectedRate !== AIUI_TTS_RATE)
        ) {
          try {
            speakBrowser(null, AIUI_TTS_RATE, false);
          } catch {
            // Ignore fallback speak error.
          }
        }
      };
      synth.speak(utterance);
    };

    const browserVoice = pickBrowserVoice(synth, voiceId);
    try {
      speakBrowser(browserVoice, rate, true);
      return recordSuccess(voiceId);
    } catch {
      try {
        speakBrowser(null, AIUI_TTS_RATE, false);
        return recordSuccess(null);
      } catch {
        return { ok: false, reason: 'speak-error' };
      }
    }
  }

  async speakInterruptible(text, options = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return { ok: false, reason: 'empty' };
    if (!this.shouldSpeak(1, options)) return { ok: false, reason: 'muted-by-mode' };

    const { synth, Utterance, AudioPlayer } = getSpeechApis(this.env);
    if (!synth || typeof Utterance !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }

    this.stopLongPlayback();
    const token = this.playbackToken;
    const voiceId = options.voice !== undefined ? options.voice : TTS_VOICES.default;

    // Native AIUI path: synthesize() + SpeechAudioPlayer with rate = 1 and async fallback chain
    if (typeof synth.synthesize === 'function' && typeof AudioPlayer === 'function') {
      this.setSpeaking(true);
      const attempts = [];
      if (voiceId && !this.unsupportedVoiceIds.has(voiceId)) {
        attempts.push({ voice: voiceId, bare: false });
      }
      attempts.push({ voice: null, bare: true });

      const startAiuiAttempt = async (attemptIndex) => {
        if (token !== this.playbackToken) {
          return { ok: false, reason: 'cancelled' };
        }
        if (attemptIndex >= attempts.length) {
          // Last-resort fallback: play directly through shared AIUI speechSynthesis.speak()
          if (typeof synth.speak === 'function') {
            const direct = this.speakAiuiDirect(synth, Utterance, cleanText, null, 'immediate');
            if (token === this.playbackToken) {
              this.setSpeaking(false);
            }
            if (direct.ok) {
              return { ok: true, interruptible: false, fallback: 'speak' };
            }
          }
          if (token === this.playbackToken) {
            this.setSpeaking(false);
          }
          return { ok: false, reason: 'synthesize-error' };
        }

        const attempt = attempts[attemptIndex];
        let task = null;
        try {
          const utterance = createUtterance(Utterance, cleanText, attempt.voice, {
            rate: AIUI_TTS_RATE,
            defaultRate: AIUI_TTS_RATE,
            bare: attempt.bare,
          });
          task = await synth.synthesize(utterance);
        } catch {
          if (attempt.voice) {
            this.unsupportedVoiceIds.add(attempt.voice);
          }
          return startAiuiAttempt(attemptIndex + 1);
        }

        if (!task || token !== this.playbackToken) {
          try {
            task?.abort?.();
          } catch {
            // Ignore stale task abort error.
          }
          return { ok: false, reason: 'cancelled' };
        }

        let player = null;
        try {
          player = new AudioPlayer(task);
        } catch {
          try {
            task?.abort?.();
          } catch {
            // Ignore task abort error.
          }
          if (attempt.voice) {
            this.unsupportedVoiceIds.add(attempt.voice);
          }
          return startAiuiAttempt(attemptIndex + 1);
        }

        this.activeTask = task;
        this.activePlayer = player;

        let cleaned = false;
        let synthesisDone = task.state === 'completed';
        let synthesisDurationSec = null;
        let sawPlaying = false;
        let audioProgressed = false;
        let lastCurrentTime = null;
        let stalledAtEndTicks = 0;
        const playStartedAt = Date.now();

        const teardownCurrent = () => {
          this.clearPlaybackMonitor();
          this.clearPlaybackListeners();
          if (this.activeTask === task) this.activeTask = null;
          if (this.activePlayer === player) this.activePlayer = null;
          try {
            player.stop?.();
          } catch {
            // Ignore cleanup errors.
          }
          try {
            player.destroy?.();
          } catch {
            // Ignore cleanup errors.
          }
        };

        const finishCleanup = () => {
          if (cleaned || token !== this.playbackToken) return;
          cleaned = true;
          teardownCurrent();
          this.setSpeaking(false);
        };

        const handleAttemptError = () => {
          if (cleaned || token !== this.playbackToken) return;
          cleaned = true;
          teardownCurrent();
          try {
            task.abort?.();
          } catch {
            // Ignore abort error.
          }
          if (!audioProgressed) {
            if (attempt.voice) {
              this.unsupportedVoiceIds.add(attempt.voice);
            }
            void startAiuiAttempt(attemptIndex + 1);
            return;
          }
          this.setSpeaking(false);
        };

        const registerListener = (target, type, handler) => {
          const dispose = addTargetListener(target, type, handler);
          if (dispose) this.playbackListenerCleanups.push(dispose);
        };

        // Listen for genuine audio playback completion on both SpeechAudioPlayer and its inner AudioPlayer.
        registerListener(player, 'ended', finishCleanup);
        registerListener(player, 'error', handleAttemptError);
        const innerAudio = player.audioPlayer && player.audioPlayer !== player
          ? player.audioPlayer
          : null;
        if (innerAudio) {
          registerListener(innerAudio, 'ended', finishCleanup);
          registerListener(innerAudio, 'error', handleAttemptError);
        }

        // Track actual audio chunks and handle synthesis errors with automatic fallback retry.
        // Synthesis completion (task.finished resolving) means audio bytes finished generating, NOT playback end!
        registerListener(task, 'chunk', () => {
          audioProgressed = true;
        });
        registerListener(task, 'error', handleAttemptError);
        registerListener(task, 'abort', finishCleanup);

        if (task.finished && typeof task.finished.then === 'function') {
          task.finished.then(
            (meta) => {
              if (cleaned || token !== this.playbackToken) return;
              if (task.state === 'errored') {
                handleAttemptError();
                return;
              }
              synthesisDone = true;
              const normalized = normalizeDurationSeconds(meta?.duration, cleanText.length);
              if (normalized !== null) {
                synthesisDurationSec = normalized;
              }
            },
            () => {
              handleAttemptError();
            },
          );
        }

        const pollTimer = setInterval(() => {
          if (cleaned || token !== this.playbackToken) {
            this.clearPlaybackMonitor();
            return;
          }
          const cur = readFirstFiniteNumber(player.currentTime, innerAudio?.currentTime);
          const dur = readFirstPositiveDuration(
            cleanText.length,
            player.duration,
            innerAudio?.duration,
            synthesisDurationSec,
          );
          const paused = readFirstBoolean(player.paused, innerAudio?.paused);

          if (paused === false || (cur !== null && cur > 0.05)) {
            sawPlaying = true;
          }
          if (cur !== null && cur > 0.15) {
            audioProgressed = true;
          }

          if (!synthesisDone) {
            if (cur !== null) lastCurrentTime = cur;
            return;
          }

          // Case 1: Runtime flips paused=true after playback reaches the end.
          if (
            sawPlaying
            && paused === true
            && (dur === null || cur === null || cur >= Math.max(0, dur - 0.25))
          ) {
            finishCleanup();
            return;
          }

          // Case 2: currentTime reaches duration and stops advancing for 3 ticks (~750ms).
          if (cur !== null && dur !== null && cur >= Math.max(0, dur - 0.15)) {
            if (lastCurrentTime !== null && Math.abs(cur - lastCurrentTime) < 0.01) {
              stalledAtEndTicks += 1;
            } else {
              stalledAtEndTicks = 0;
            }
            if (stalledAtEndTicks >= 3) {
              finishCleanup();
              return;
            }
          } else {
            stalledAtEndTicks = 0;
          }

          // Case 3: Host exposes neither 'ended' event nor live currentTime updates.
          // Wait past a conservative upper bound so playback is guaranteed complete before cleanup.
          const noLiveProgress = cur === null || (cur === 0 && (lastCurrentTime === null || lastCurrentTime === 0));
          if (noLiveProgress) {
            const estimatedSec = Math.max(
              dur || 0,
              Math.max(3, (cleanText.length * FALLBACK_CHAR_DURATION_SEC) / AIUI_TTS_RATE),
            );
            if (Date.now() - playStartedAt >= estimatedSec * 1000 + FALLBACK_END_BUFFER_MS) {
              finishCleanup();
              return;
            }
          }

          if (cur !== null) lastCurrentTime = cur;
        }, this.pollIntervalMs);
        pollTimer?.unref?.();
        this.playbackMonitorTimer = pollTimer;

        try {
          player.play();
          return { ok: true, interruptible: true, voice: attempt.voice };
        } catch {
          cleaned = true;
          teardownCurrent();
          try {
            task.abort?.();
          } catch {
            // Ignore abort error.
          }
          if (attempt.voice) {
            this.unsupportedVoiceIds.add(attempt.voice);
          }
          return startAiuiAttempt(attemptIndex + 1);
        }
      };

      return startAiuiAttempt(0);
    }

    // Stripped AIUI runtime without SpeechAudioPlayer: use direct AIUI speak() with rate = 1
    if (!this.isBrowserWebSpeech() && typeof synth.speak === 'function') {
      const direct = this.speakAiuiDirect(synth, Utterance, cleanText, voiceId, 'immediate');
      return direct.ok ? { ok: true, interruptible: false, voice: direct.voice } : direct;
    }

    // Browser preview fallback using Web Speech API (supports cancel + onend + local voice priority)
    if (typeof synth.speak === 'function') {
      const rate = normalizeRate(options.rate, DEFAULT_TTS_RATE);
      const startBrowserSpeak = (selectedVoice, selectedRate, allowFallback) => {
        const utterance = createUtterance(Utterance, cleanText, selectedVoice, {
          rate: selectedRate,
          defaultRate: DEFAULT_TTS_RATE,
          pitch: options.pitch,
        });
        this.activeUtterance = utterance;
        this.setSpeaking(true);
        if (synth.paused && typeof synth.resume === 'function') {
          try {
            synth.resume();
          } catch {
            // Ignore browser resume errors.
          }
        }
        utterance.onend = () => {
          if (token === this.playbackToken) {
            this.activeUtterance = null;
            this.setSpeaking(false);
          }
        };
        utterance.onerror = (event) => {
          if (token !== this.playbackToken) return;
          const errCode = String(event?.error || '').toLowerCase();
          if (errCode === 'not-allowed') {
            this.activeUtterance = null;
            this.setSpeaking(false);
            this.pendingAutoplayReplay = { text: cleanText, options };
            return;
          }
          if (
            allowFallback
            && errCode !== 'canceled'
            && errCode !== 'interrupted'
            && (selectedVoice !== null || selectedRate !== AIUI_TTS_RATE)
          ) {
            try {
              startBrowserSpeak(null, AIUI_TTS_RATE, false);
              return;
            } catch {
              // Fall through to clean shutdown.
            }
          }
          this.activeUtterance = null;
          this.setSpeaking(false);
        };
        synth.speak(utterance);
      };

      const browserVoice = pickBrowserVoice(synth, voiceId);
      try {
        startBrowserSpeak(browserVoice, rate, true);
        return { ok: true, interruptible: true };
      } catch {
        try {
          startBrowserSpeak(null, AIUI_TTS_RATE, false);
          return { ok: true, interruptible: true };
        } catch {
          this.activeUtterance = null;
          this.setSpeaking(false);
          return { ok: false, reason: 'speak-error' };
        }
      }
    }

    return { ok: false, reason: 'unavailable' };
  }

  speakMaintenanceOverdue(now = Date.now()) {
    if (this.lastOverdueAlertAt && now - this.lastOverdueAlertAt < OVERDUE_ALERT_COOLDOWN_MS) {
      return { ok: false, reason: 'cooldown' };
    }
    const result = this.speakImmediate(0, MAINTENANCE_OVERDUE_TTS, { voice: TTS_VOICES.default });
    if (result.ok) {
      this.lastOverdueAlertAt = now;
    }
    return result;
  }
}
