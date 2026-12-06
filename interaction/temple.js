// Rokid Glasses temple input mapper.
// Per AIUI events.md: use Enter / Backspace / ArrowUp / ArrowDown (and verified device
// aliases such as horizontal temple swipes and hardware back keys) for concrete actions;
// bare GlobalHook is an undifferentiated raw temple touch signal and must NOT trigger confirm taps
// (otherwise a single hardware tap emits GlobalHook followed 300-470ms later by Enter, causing double-triggers).

export const DOUBLE_TAP_WINDOW_MS = 260;
export const TAP_DOWN_PAIR_MS = 1200;
export const TAP_BOUNCE_MS = 45;
export const BACK_SIGNAL_COALESCE_MS = 260;
export const DIRECTION_SIGNAL_COALESCE_MS = 360;
export const SWIPE_TAIL_TAP_SUPPRESS_MS = 60;
export const TAP_ALIAS_COALESCE_MS = 220;
export const TEMP_TEMPLE_TIMEOUT_MS = 30_000;
export const TEMP_TEMPLE_WAKE_TAP_SUPPRESS_MS = 550;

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
    backDownAt: 0,
    lastBackSignalAt: 0,
    directionDownGesture: '',
    directionDownAt: 0,
    lastDirectionGesture: '',
    lastDirectionFiredAt: 0,
    lastDirectionAt: 0,
  };
}

function collectRawValues(eventOrCode) {
  if (typeof eventOrCode === 'string') return [eventOrCode];
  if (!eventOrCode || typeof eventOrCode !== 'object') return [];

  const detail = eventOrCode.detail && typeof eventOrCode.detail === 'object'
    ? eventOrCode.detail
    : {};
  return [
    eventOrCode.code,
    eventOrCode.key,
    eventOrCode.keyName,
    eventOrCode.name,
    eventOrCode.action,
    eventOrCode.gesture,
    eventOrCode.direction,
    detail.code,
    detail.key,
    detail.keyName,
    detail.name,
    detail.action,
    detail.gesture,
    detail.direction,
  ].filter((value) => typeof value === 'string' && value.trim().length > 0);
}

function normalizeToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s_.-]+/g, '');
}

function collectInputTokens(eventOrCode) {
  const rawValues = collectRawValues(eventOrCode);
  const tokens = new Set();
  for (let i = 0; i < rawValues.length; i += 1) {
    const raw = rawValues[i];
    const whole = normalizeToken(raw);
    if (whole) tokens.add(whole);
    const parts = raw.split(/[\s./:]+/);
    if (parts.length > 1) {
      for (let j = 0; j < parts.length; j += 1) {
        const part = normalizeToken(parts[j]);
        if (part) tokens.add(part);
      }
    }
  }
  return [...tokens];
}

function collectPrimaryCode(eventOrCode) {
  if (typeof eventOrCode === 'string') return normalizeToken(eventOrCode);
  if (!eventOrCode || typeof eventOrCode !== 'object') return '';
  const raw = eventOrCode.code || (eventOrCode.detail && eventOrCode.detail.code) || '';
  return normalizeToken(raw);
}

function collectKeyCode(eventOrCode) {
  if (!eventOrCode || typeof eventOrCode !== 'object') return 0;
  const detail = eventOrCode.detail && typeof eventOrCode.detail === 'object'
    ? eventOrCode.detail
    : {};
  const raw = eventOrCode.keyCode ?? eventOrCode.which ?? detail.keyCode ?? detail.which ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

export function normalizeTempleInput(eventOrCode) {
  return collectRawValues(eventOrCode)
    .map(normalizeToken)
    .filter(Boolean)
    .join('');
}

function tapSignalKind(eventOrCode) {
  const tokens = collectInputTokens(eventOrCode);
  const keyCode = collectKeyCode(eventOrCode);
  if (tokens.some((t) => t === 'enter' || t.includes('enter') || t === 'return')) return 'enter';
  if (tokens.some((t) => t.includes('primaryclick'))) return 'primaryclick';
  if (tokens.some((t) => t.includes('dpadcenter') || t === 'dpadok' || t === 'select' || t === 'ok' || t === 'confirm')) return 'select';
  if (tokens.some((t) => t === 'tap' || t.includes('singletap') || t === 'click' || t === 'singleclick' || t === 'shortpress')) return 'tap';
  if (keyCode === 13 || keyCode === 66) return 'enter';
  if (keyCode === 23) return 'select';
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

function isDesktopOnlyCode(token) {
  return (
    token === 'numpadenter'
    || token === 'space'
    || token === 'spacebar'
    || token === 'tab'
    || /^key[a-z]$/.test(token)
    || /^digit[0-9]$/.test(token)
  );
}

export function templeGesture(eventOrCode) {
  const tokens = collectInputTokens(eventOrCode);
  const primaryCode = collectPrimaryCode(eventOrCode);
  const keyCode = collectKeyCode(eventOrCode);
  if (tokens.length === 0 && !keyCode) return null;

  // Reject desktop-only keyboard shortcuts explicitly (e.g. NumpadEnter even when key === 'Enter').
  if (primaryCode && isDesktopOnlyCode(primaryCode)) {
    return null;
  }
  if (!primaryCode && tokens.length > 0 && tokens.every(isDesktopOnlyCode)) {
    return null;
  }

  const clickCount = Number(
    eventOrCode && typeof eventOrCode === 'object'
      ? eventOrCode.clickCount
        || (eventOrCode.detail && eventOrCode.detail.clickCount)
      : 0,
  );
  if (clickCount >= 2) return 'back';

  // Rokid temple double-tap & hardware back signals (evaluated BEFORE bare GlobalHook
  // so compound codes like GlobalHook.Backspace or { code: 'GlobalHook', key: 'Backspace' }
  // are intercepted rather than letting the host close the single-Page app).
  if (
    tokens.some((t) => (
      t.includes('doubletap')
      || t.includes('doubleclick')
      || t === 'backspace'
      || t.includes('backspace')
      || t === 'back'
      || t === 'goback'
      || t === 'browserback'
      || t === 'keyback'
      || t === 'appback'
      || t === 'navigateback'
      || t === 'keycodeback'
      || t === 'escape'
      || t === 'esc'
      || t.includes('goback')
      || t.includes('browserback')
      || t.includes('keycodeback')
    ))
    || keyCode === 4
    || keyCode === 8
    || keyCode === 27
  ) {
    return 'back';
  }

  // Rokid temple forward/up/left swipe (previous focus)
  if (
    tokens.some((t) => (
      t.includes('swipeup')
      || t.includes('slideup')
      || t.includes('arrowup')
      || t.includes('directionup')
      || t.includes('dpadup')
      || t.includes('swipeleft')
      || t.includes('slideleft')
      || t.includes('arrowleft')
      || t.includes('directionleft')
      || t.includes('dpadleft')
      || t.includes('swipeforward')
      || t.includes('slideforward')
      || t.includes('directionforward')
      || t.includes('swipeprev')
      || t === 'pageup'
      || t === 'up'
      || t === 'left'
      || t === 'forward'
      || t === 'prev'
      || t === 'previous'
    ))
    || keyCode === 19
    || keyCode === 21
    || keyCode === 37
    || keyCode === 38
  ) {
    return 'previous';
  }

  // Rokid temple backward/down/right swipe (next focus)
  if (
    tokens.some((t) => (
      t.includes('swipedown')
      || t.includes('slidedown')
      || t.includes('arrowdown')
      || t.includes('directiondown')
      || t.includes('dpaddown')
      || t.includes('swiperight')
      || t.includes('slideright')
      || t.includes('arrowright')
      || t.includes('directionright')
      || t.includes('dpadright')
      || t.includes('swipebackward')
      || t.includes('slidebackward')
      || t.includes('directionbackward')
      || t.includes('swipenext')
      || t === 'pagedown'
      || t === 'down'
      || t === 'right'
      || t === 'backward'
      || t === 'next'
    ))
    || keyCode === 20
    || keyCode === 22
    || keyCode === 39
    || keyCode === 40
  ) {
    return 'next';
  }

  // Rokid temple single-tap confirm (Enter / PrimaryClick / Tap / DpadCenter / numeric keyCode)
  if (
    tokens.some((t) => (
      t === 'enter'
      || t === 'globalhookenter'
      || t === 'keycodeenter'
      || t === 'keyenter'
      || t === 'return'
      || t.includes('primaryclick')
      || t === 'tap'
      || t.includes('singletap')
      || t === 'click'
      || t === 'singleclick'
      || t === 'shortpress'
      || t.includes('dpadcenter')
      || t === 'dpadok'
      || t === 'select'
      || t === 'confirm'
      || t === 'ok'
    ))
    || keyCode === 13
    || keyCode === 23
    || keyCode === 66
  ) {
    return 'tap';
  }

  // Bare GlobalHook is an undifferentiated touch-down hook emitted before Enter/Backspace/Swipe.
  // Never treat bare GlobalHook as a confirm tap.
  if (tokens.some((t) => t.includes('globalhook'))) return null;

  return null;
}

export function isTempleTouchSignal(eventOrCode) {
  const tokens = collectInputTokens(eventOrCode);
  const primaryCode = collectPrimaryCode(eventOrCode);
  const keyCode = collectKeyCode(eventOrCode);
  if (tokens.length === 0 && !keyCode) return false;
  if (primaryCode && isDesktopOnlyCode(primaryCode)) return false;
  if (!primaryCode && tokens.length > 0 && tokens.every(isDesktopOnlyCode)) return false;
  if (templeGesture(eventOrCode) !== null) return true;
  return tokens.some((t) => t.includes('globalhook'));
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
    if (gesture === 'previous' || gesture === 'next') {
      state.directionDownGesture = gesture;
      state.directionDownAt = now;
      state.lastDirectionAt = now;
    }
    return { type: 'consume' };
  }

  if (gesture === 'previous' || gesture === 'next') {
    const lastFiredAt = Number(state.lastDirectionFiredAt) || 0;
    const withinCoalesce = Boolean(
      state.lastDirectionGesture === gesture
      && lastFiredAt
      && now >= lastFiredAt
      && now - lastFiredAt <= DIRECTION_SIGNAL_COALESCE_MS,
    );

    if (phase === 'down') {
      state.directionDownGesture = gesture;
      state.directionDownAt = now;
      state.lastDirectionAt = now;
      if (withinCoalesce) {
        return { type: 'consume' };
      }
      state.lastDirectionGesture = gesture;
      state.lastDirectionFiredAt = now;
      return { type: gesture };
    }

    const downAt = Number(state.directionDownAt) || 0;
    if (
      state.directionDownGesture === gesture
      && downAt
      && now - downAt <= TAP_DOWN_PAIR_MS
    ) {
      state.directionDownGesture = '';
      state.directionDownAt = 0;
      state.lastDirectionAt = now;
      return { type: 'consume' };
    }

    if (withinCoalesce) {
      state.directionDownGesture = '';
      state.directionDownAt = 0;
      state.lastDirectionAt = now;
      return { type: 'consume' };
    }

    state.directionDownGesture = '';
    state.directionDownAt = 0;
    state.lastDirectionGesture = gesture;
    state.lastDirectionFiredAt = now;
    state.lastDirectionAt = now;
    return { type: gesture };
  }

  if (gesture === 'back') {
    const lastAt = Number(state.lastBackSignalAt) || 0;
    if (phase === 'down') {
      state.backDownAt = now;
      if (lastAt && now - lastAt < BACK_SIGNAL_COALESCE_MS) {
        return { type: 'consume' };
      }
      state.lastBackSignalAt = now;
      clearPendingTap(state);
      return { type: 'back' };
    }

    const backDownAt = Number(state.backDownAt) || 0;
    state.backDownAt = 0;
    if (backDownAt && now - backDownAt <= TAP_DOWN_PAIR_MS) {
      return { type: 'consume' };
    }
    if (lastAt && now - lastAt < BACK_SIGNAL_COALESCE_MS) {
      return { type: 'consume' };
    }
    state.lastBackSignalAt = now;
    clearPendingTap(state);
    return { type: 'back' };
  }

  const kind = tapSignalKind(eventOrCode) || 'tap';
  if (!state.downAtByKind || typeof state.downAtByKind !== 'object') {
    state.downAtByKind = {};
  }

  if (phase === 'down') {
    const sameKindDownAt = Number(state.downAtByKind[kind]) || 0;
    if (sameKindDownAt && now - sameKindDownAt <= TAP_BOUNCE_MS) {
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
  if (lastDirectionAt && now - lastDirectionAt <= SWIPE_TAIL_TAP_SUPPRESS_MS) {
    return { type: 'consume' };
  }

  state.tapDownAt = 0;
  state.lastTapUpAt = now;
  state.lastTapUpKind = kind;
  const sequence = registerTapSignal(state, now, eventOrCode);
  if (sequence === 'duplicate') return { type: 'consume' };
  return sequence ? { type: 'tap', sequence } : null;
}
