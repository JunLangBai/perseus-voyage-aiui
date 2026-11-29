// Layered TTS Speech Controller for Rokid AIUI & Browser Preview (v2.0)
// Follows AIUI references/apis/ai.md strictly:
// - Short P0/P2 announcements use speechSynthesis.speak(utterance, 'enqueue') by default so
//   consecutive announcements play completely without cutting each other off.
// - Interruptible P1 long reading (mail detail) uses speechSynthesis.synthesize() + SpeechAudioPlayer
//   because AIUI does not expose speechSynthesis.cancel(). Crucially, task.finished signals synthesis
//   completion (much earlier than audio playback end), so player.destroy() is deferred until actual
//   playback completion or explicit stopLongPlayback().
// - Safely degrades with 0 errors when speech APIs or voice IDs are unavailable.

import { MAINTENANCE_OVERDUE_TTS, TTS_VOICES } from '../game/content.js';

export const OVERDUE_ALERT_COOLDOWN_MS = 60 * 1000;
export const DUPLICATE_P2_COOLDOWN_MS = 2200;
const PLAYBACK_POLL_MS = 250;
const FALLBACK_CHAR_DURATION_SEC = 0.35;
const FALLBACK_END_BUFFER_MS = 3000;

function getSpeechApis(env = globalThis) {
  const synth = env?.speechSynthesis || null;
  const Utterance = env?.SpeechSynthesisUtterance || null;
  const AudioPlayer = env?.SpeechAudioPlayer || null;
  return { synth, Utterance, AudioPlayer };
}

function createUtterance(Utterance, text, voiceId = null) {
  const utterance = new Utterance(text);
  utterance.lang = 'zh-CN';
  utterance.rate = 1;
  utterance.pitch = 1;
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

  stopLongPlayback(options = {}) {
    const forceCancel = Boolean(options.forceCancel);
    const wasSpeakingLong = this.speaking
      || Boolean(this.activePlayer || this.activeTask || this.activeUtterance);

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
    const trySpeak = (selectedVoice) => {
      const utterance = createUtterance(Utterance, cleanText, selectedVoice);
      if (this.supportsInterruptiblePlayer()) {
        synth.speak(utterance, speakMode);
      } else {
        if (options.interrupt && typeof synth.cancel === 'function') {
          try {
            synth.cancel();
            this.pendingUtterances.clear();
          } catch {
            // Ignore cancel errors in browser preview.
          }
        }
        // Keep strong reference until onend/onerror to prevent browser GC from truncating speech.
        this.pendingUtterances.add(utterance);
        const release = () => {
          this.pendingUtterances.delete(utterance);
        };
        utterance.onend = release;
        utterance.onerror = release;
        synth.speak(utterance);
      }
    };

    const recordSuccess = (usedVoice) => {
      if (priority === 2) {
        this.lastP2Text = cleanText;
        this.lastP2At = now;
      }
      return { ok: true, voice: usedVoice, mode: speakMode };
    };

    try {
      trySpeak(voiceId);
      return recordSuccess(voiceId);
    } catch {
      if (voiceId) {
        try {
          trySpeak(null);
          return recordSuccess(null);
        } catch {
          return { ok: false, reason: 'speak-error' };
        }
      }
      return { ok: false, reason: 'speak-error' };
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

    // Native AIUI path: synthesize() + SpeechAudioPlayer for instant stop/destroy support
    if (typeof synth.synthesize === 'function' && typeof AudioPlayer === 'function') {
      this.setSpeaking(true);
      const runSynthesis = async (selectedVoice) => {
        const utterance = createUtterance(Utterance, cleanText, selectedVoice);
        return synth.synthesize(utterance);
      };

      let task = null;
      try {
        task = await runSynthesis(voiceId);
      } catch {
        if (voiceId && token === this.playbackToken) {
          try {
            task = await runSynthesis(null);
          } catch {
            if (token === this.playbackToken) this.setSpeaking(false);
            return { ok: false, reason: 'synthesize-error' };
          }
        } else {
          if (token === this.playbackToken) this.setSpeaking(false);
          return { ok: false, reason: 'synthesize-error' };
        }
      }

      if (!task || token !== this.playbackToken) {
        try {
          task?.abort?.();
        } catch {
          // Ignore stale task abort error.
        }
        return { ok: false, reason: 'cancelled' };
      }

      try {
        const player = new AudioPlayer(task);
        this.activeTask = task;
        this.activePlayer = player;

        let cleaned = false;
        let synthesisDone = task.state === 'completed';
        let synthesisDurationSec = null;
        let sawPlaying = false;
        let lastCurrentTime = null;
        let stalledAtEndTicks = 0;
        const playStartedAt = Date.now();

        const finishCleanup = () => {
          if (cleaned || token !== this.playbackToken) return;
          cleaned = true;
          this.clearPlaybackMonitor();
          this.clearPlaybackListeners();
          this.activeTask = null;
          this.activePlayer = null;
          try {
            player.destroy?.();
          } catch {
            // Ignore cleanup errors.
          }
          this.setSpeaking(false);
        };

        const registerListener = (target, type, handler) => {
          const dispose = addTargetListener(target, type, handler);
          if (dispose) this.playbackListenerCleanups.push(dispose);
        };

        // Listen for genuine audio playback completion on both SpeechAudioPlayer and its inner AudioPlayer.
        registerListener(player, 'ended', finishCleanup);
        registerListener(player, 'error', finishCleanup);
        const innerAudio = player.audioPlayer && player.audioPlayer !== player
          ? player.audioPlayer
          : null;
        if (innerAudio) {
          registerListener(innerAudio, 'ended', finishCleanup);
          registerListener(innerAudio, 'error', finishCleanup);
        }

        // Only synthesis errors/aborts should tear down the player; synthesis completion
        // (task.finished resolving) means audio bytes finished generating, NOT that playback ended!
        registerListener(task, 'error', finishCleanup);
        registerListener(task, 'abort', finishCleanup);

        if (task.finished && typeof task.finished.then === 'function') {
          task.finished.then(
            (meta) => {
              if (cleaned || token !== this.playbackToken) return;
              synthesisDone = true;
              const normalized = normalizeDurationSeconds(meta?.duration, cleanText.length);
              if (normalized !== null) {
                synthesisDurationSec = normalized;
              }
            },
            () => {
              finishCleanup();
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
              Math.max(3, cleanText.length * FALLBACK_CHAR_DURATION_SEC),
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

        player.play();
        return { ok: true, interruptible: true };
      } catch {
        this.stopLongPlayback();
        return { ok: false, reason: 'player-error' };
      }
    }

    // Browser preview fallback using Web Speech API (supports cancel + onend)
    if (typeof synth.speak === 'function') {
      try {
        const utterance = createUtterance(Utterance, cleanText, null);
        this.activeUtterance = utterance;
        this.setSpeaking(true);
        utterance.onend = () => {
          if (token === this.playbackToken) {
            this.activeUtterance = null;
            this.setSpeaking(false);
          }
        };
        utterance.onerror = () => {
          if (token === this.playbackToken) {
            this.activeUtterance = null;
            this.setSpeaking(false);
          }
        };
        synth.speak(utterance);
        return { ok: true, interruptible: true };
      } catch {
        this.activeUtterance = null;
        this.setSpeaking(false);
        return { ok: false, reason: 'speak-error' };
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
