// Rokid Glasses temple input mapper.
// Per AIUI events.md: use Enter / Backspace / ArrowUp / ArrowDown for concrete actions;
// GlobalHook is an undifferentiated raw temple touch signal and must NOT trigger confirm taps
// (otherwise a single hardware tap emits GlobalHook followed 250-450ms later by Enter, causing double-triggers).

export const DOUBLE_TAP_WINDOW_MS = 360;
export const TAP_DOWN_PAIR_MS = 1200;
export const BACK_SIGNAL_COALESCE_MS = 260;
export const DIRECTION_SIGNAL_COALESCE_MS = 220;
export const TAP_ALIAS_COALESCE_MS = 220;

export function createTempleInputState() {
  return {
    lastTapSignalAt: 0,
    pendingTapAt: 0,
    pendingTapKind: '',
    tapDownAt: 0,
    downAtByKind: {},
    lastTapDownAt: 0,
    lastTapDownKind: '',
    lastTapUpAt: 0,
    lastTapUpKind: '',
    lastBackSignalAt: 0,
    lastDirectionGesture: '',
    lastDirectionAt: 0,
  };
}

function collectInputText(eventOrCode) {
  if (typeof eventOrCode === 'string') return eventOrCode;
  if (!eventOrCode || typeof eventOrCode !== 'object') return '';

  const detail = eventOrCode.detail && typeof eventOrCode.detail === 'object'
    ? eventOrCode.detail
    : {};
  return [
    eventOrCode.code,
    eventOrCode.action,
    eventOrCode.gesture,
    eventOrCode.direction,
    detail.code,
    detail.action,
    detail.gesture,
    detail.direction,
  ].filter((value) => value !== undefined && value !== null).join(' ');
}

export function normalizeTempleInput(eventOrCode) {
  return collectInputText(eventOrCode)
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function tapSignalKind(eventOrCode) {
  const text = normalizeTempleInput(eventOrCode);
  if (text === 'enter' || text.includes('enter')) return 'enter';
  if (text.includes('primaryclick')) return 'primaryclick';
  if (text.includes('tap')) return 'tap';
  return '';
}

function isPairedTapAlias(previousKind, currentKind, elapsedMs) {
  if (!previousKind || !currentKind || elapsedMs < 0 || elapsedMs > TAP_ALIAS_COALESCE_MS) {
    return false;
  }
  return (
    previousKind === 'enter' && currentKind === 'primaryclick'
  ) || (
    currentKind === 'enter' && previousKind === 'primaryclick'
  );
}

export function templeGesture(eventOrCode) {
  const text = normalizeTempleInput(eventOrCode);
  if (!text) return null;

  // GlobalHook is an undifferentiated touch-down hook emitted before Enter/Backspace/Swipe.
  // Never treat it as a confirm tap.
  if (text.includes('globalhook')) return null;

  const clickCount = Number(
    eventOrCode && typeof eventOrCode === 'object'
      ? eventOrCode.clickCount
        || (eventOrCode.detail && eventOrCode.detail.clickCount)
      : 0,
  );
  if (clickCount >= 2) return 'back';

  // Rokid temple double-tap & hardware Backspace signal
  if (
    text.includes('doubletap')
    || text.includes('doubleclick')
    || text === 'backspace'
    || text.includes('backspace')
  ) {
    return 'back';
  }

  // Rokid temple forward/up swipe
  if (
    text.includes('swipeup')
    || text === 'arrowup'
    || text.includes('arrowup')
    || text.includes('directionup')
  ) {
    return 'previous';
  }

  // Rokid temple backward/down swipe
  if (
    text.includes('swipedown')
    || text === 'arrowdown'
    || text.includes('arrowdown')
    || text.includes('directiondown')
  ) {
    return 'next';
  }

  // Rokid temple single-tap confirm (Enter / PrimaryClick / Tap)
  if (
    text === 'enter'
    || text.includes('primaryclick')
    || text === 'tap'
    || text.includes('singletap')
  ) {
    return 'tap';
  }

  return null;
}

export function registerTapSignal(state = {}, now = Date.now(), eventOrCode = null) {
  const pendingTapAt = Number(state.pendingTapAt) || 0;
  const signalKind = tapSignalKind(eventOrCode);
  if (pendingTapAt && now - pendingTapAt <= DOUBLE_TAP_WINDOW_MS) {
    if (isPairedTapAlias(state.pendingTapKind, signalKind, now - pendingTapAt)) {
      return 'duplicate';
    }
    state.pendingTapAt = 0;
    state.pendingTapKind = '';
    return 'double';
  }

  state.pendingTapAt = now;
  state.pendingTapKind = signalKind;
  return 'single';
}

export function clearPendingTap(state = {}) {
  state.pendingTapAt = 0;
  state.pendingTapKind = '';
}

export function moveFocusIndex(index, length, delta) {
  if (length <= 0) return -1;
  const normalized = Number.isInteger(index) && index >= 0 && index < length ? index : 0;
  const direction = delta < 0 ? -1 : 1;
  return (normalized + direction + length) % length;
}

export function findFocusIndex(targets, targetId) {
  if (!Array.isArray(targets)) return -1;
  return targets.findIndex((target) => target && target.id === targetId);
}

export function findDefaultFocusIndex(targets) {
  if (!Array.isArray(targets) || targets.length === 0) return -1;
  const preferred = targets.findIndex((target) => target && target.default === true);
  return preferred >= 0 ? preferred : 0;
}

export function templeIntent(eventOrCode, phase, state = {}, now = Date.now()) {
  const gesture = templeGesture(eventOrCode);
  if (!gesture) return null;
  if (
    eventOrCode
    && typeof eventOrCode === 'object'
    && eventOrCode.repeat
  ) {
    return { type: 'consume' };
  }

  if (gesture === 'previous' || gesture === 'next') {
    if (phase === 'up') {
      const lastAt = Number(state.lastDirectionAt) || 0;
      if (
        state.lastDirectionGesture === gesture
        && now - lastAt <= DIRECTION_SIGNAL_COALESCE_MS
      ) {
        state.lastDirectionGesture = '';
        state.lastDirectionAt = 0;
        return { type: 'consume' };
      }
    }

    state.lastDirectionGesture = gesture;
    state.lastDirectionAt = now;
    return { type: gesture };
  }

  if (gesture === 'back') {
    const lastAt = Number(state.lastBackSignalAt) || 0;
    if (now - lastAt < BACK_SIGNAL_COALESCE_MS) return { type: 'consume' };
    state.lastBackSignalAt = now;
    return { type: 'back' };
  }

  const kind = tapSignalKind(eventOrCode) || 'tap';
  if (!state.downAtByKind || typeof state.downAtByKind !== 'object') {
    state.downAtByKind = {};
  }

  if (phase === 'down') {
    const sameKindDownAt = Number(state.downAtByKind[kind]) || 0;
    if (sameKindDownAt && now - sameKindDownAt <= TAP_DOWN_PAIR_MS) {
      return { type: 'consume' };
    }

    const lastDownAt = Number(state.lastTapDownAt) || 0;
    const isPairedAliasDown = Boolean(
      lastDownAt && isPairedTapAlias(state.lastTapDownKind, kind, now - lastDownAt),
    );

    state.downAtByKind[kind] = now;
    state.tapDownAt = now;

    if (isPairedAliasDown) {
      return { type: 'consume' };
    }

    state.lastTapDownAt = now;
    state.lastTapDownKind = kind;
    const sequence = registerTapSignal(state, now, eventOrCode);
    if (sequence === 'duplicate') return { type: 'consume' };
    return sequence ? { type: 'tap', sequence } : null;
  }

  // Phase === 'up': consume any release belonging to a tracked down or paired alias.
  const kindDownAt = Number(state.downAtByKind[kind]) || 0;
  delete state.downAtByKind[kind];
  if (kindDownAt && now - kindDownAt <= TAP_DOWN_PAIR_MS) {
    state.tapDownAt = 0;
    state.lastTapUpAt = now;
    state.lastTapUpKind = kind;
    return { type: 'consume' };
  }

  const tapDownAt = Number(state.tapDownAt) || 0;
  if (tapDownAt && now - tapDownAt <= TAP_DOWN_PAIR_MS) {
    state.tapDownAt = 0;
    state.lastTapUpAt = now;
    state.lastTapUpKind = kind;
    return { type: 'consume' };
  }

  const lastUpAt = Number(state.lastTapUpAt) || 0;
  if (lastUpAt && isPairedTapAlias(state.lastTapUpKind, kind, now - lastUpAt)) {
    return { type: 'consume' };
  }
  const lastDownAt = Number(state.lastTapDownAt) || 0;
  if (lastDownAt && isPairedTapAlias(state.lastTapDownKind, kind, now - lastDownAt)) {
    state.lastTapUpAt = now;
    state.lastTapUpKind = kind;
    return { type: 'consume' };
  }
  const lastDirectionAt = Number(state.lastDirectionAt) || 0;
  if (lastDirectionAt && now - lastDirectionAt <= DIRECTION_SIGNAL_COALESCE_MS) {
    return { type: 'consume' };
  }

  state.tapDownAt = 0;
  state.lastTapUpAt = now;
  state.lastTapUpKind = kind;
  const sequence = registerTapSignal(state, now, eventOrCode);
  if (sequence === 'duplicate') return { type: 'consume' };
  return sequence ? { type: 'tap', sequence } : null;
}
