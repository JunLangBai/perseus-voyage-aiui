import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIRECTION_SIGNAL_COALESCE_MS,
  DOUBLE_TAP_WINDOW_MS,
  TEMP_TEMPLE_TIMEOUT_MS,
  clearPendingTap,
  createTempleInputState,
  findDefaultFocusIndex,
  isTempleTouchSignal,
  moveFocusIndex,
  registerTapSignal,
  templeGesture,
  templeIntent,
} from '../interaction/temple.js';

function inputState() {
  return createTempleInputState();
}

test('temple input aliases map concrete gestures, horizontal swipes, and back keys while ignoring bare GlobalHook', () => {
  assert.equal(templeGesture('GlobalHook'), null);
  assert.equal(templeGesture({ code: 'GlobalHook', key: 'Unidentified' }), null);
  assert.equal(templeGesture('Enter'), 'tap');
  assert.equal(templeGesture({ code: 'Enter', key: 'Enter' }), 'tap');
  assert.equal(templeGesture({ key: 'Enter' }), 'tap');
  assert.equal(templeGesture('PrimaryClick'), 'tap');
  assert.equal(templeGesture({ code: 'DpadCenter' }), 'tap');
  assert.equal(templeGesture({ code: 'KEYCODE_ENTER' }), 'tap');
  assert.equal(templeGesture({ code: 'Return' }), 'tap');
  assert.equal(templeGesture({ keyCode: 13 }), 'tap');
  assert.equal(templeGesture({ keyCode: 23 }), 'tap');
  assert.equal(templeGesture({ keyCode: 66 }), 'tap');
  assert.equal(templeGesture({ code: 'SwipeUp' }), 'previous');
  assert.equal(templeGesture({ code: 'SlideForward' }), 'previous');
  assert.equal(templeGesture({ direction: 'up' }), 'previous');
  assert.equal(templeGesture({ keyCode: 19 }), 'previous');
  assert.equal(templeGesture({ keyCode: 38 }), 'previous');
  assert.equal(templeGesture({ code: 'ArrowUp', key: 'ArrowUp' }), 'previous');
  assert.equal(templeGesture({ code: 'ArrowLeft' }), 'previous');
  assert.equal(templeGesture({ code: 'SwipeForward' }), 'previous');
  assert.equal(templeGesture({ code: 'ArrowDown' }), 'next');
  assert.equal(templeGesture({ code: 'SlideBackward' }), 'next');
  assert.equal(templeGesture({ direction: 'down' }), 'next');
  assert.equal(templeGesture({ keyCode: 20 }), 'next');
  assert.equal(templeGesture({ keyCode: 40 }), 'next');
  assert.equal(templeGesture({ code: 'ArrowRight' }), 'next');
  assert.equal(templeGesture({ code: 'SwipeBackward' }), 'next');
  assert.equal(templeGesture({ code: 'DoubleTap' }), 'back');
  assert.equal(templeGesture({ code: 'Backspace' }), 'back');
  assert.equal(templeGesture({ code: 'Backspace', key: 'Backspace' }), 'back');
  assert.equal(templeGesture({ key: 'Backspace' }), 'back');
  assert.equal(templeGesture({ code: 'GlobalHook.Backspace' }), 'back');
  assert.equal(templeGesture({ code: 'GlobalHook', key: 'Backspace' }), 'back');
  assert.equal(templeGesture({ code: 'GoBack' }), 'back');
  assert.equal(templeGesture({ code: 'Back' }), 'back');
  assert.equal(templeGesture({ code: 'BrowserBack' }), 'back');
  assert.equal(templeGesture({ code: 'Escape' }), 'back');
  assert.equal(templeGesture({ keyCode: 4 }), 'back');
  assert.equal(templeGesture({ keyCode: 8 }), 'back');
});

test('desktop-only keyboard shortcuts are rejected and not treated as glasses controls', () => {
  for (const event of [
    { code: 'Space', key: ' ' },
    { code: 'NumpadEnter', key: 'Enter' },
    { code: 'Tab', key: 'Tab' },
    { code: 'KeyN', key: 'n' },
    { code: 'Digit1', key: '1' },
  ]) {
    assert.equal(templeGesture(event), null, `expected ${event.code} to be ignored`);
  }
});

test('one Enter click is a single tap and a repeated click within the window is back', () => {
  const state = inputState();
  assert.deepEqual(
    templeIntent('Enter', 'down', state, 1000),
    { type: 'tap', sequence: 'single' },
  );
  assert.deepEqual(
    templeIntent('Enter', 'up', state, 1040),
    { type: 'consume' },
  );
  assert.deepEqual(
    templeIntent('Enter', 'down', state, 1180),
    { type: 'tap', sequence: 'double' },
  );
  assert.equal(state.pendingTapAt, 0);
});

test('GlobalHook followed by delayed Enter counts as exactly one click (never double-fires)', () => {
  const state = inputState();
  // On real Rokid Glasses, raw GlobalHook fires on touch-down while Enter arrives 300-400ms later
  assert.equal(templeIntent('GlobalHook', 'down', state, 1000), null);
  assert.equal(templeIntent('GlobalHook', 'up', state, 1080), null);
  assert.deepEqual(
    templeIntent('Enter', 'down', state, 1380),
    { type: 'tap', sequence: 'single' },
  );
  assert.deepEqual(
    templeIntent('Enter', 'up', state, 1420),
    { type: 'consume' },
  );
  assert.equal(state.pendingTapAt, 1380);
});

test('held Enter past 360ms or paired PrimaryClick aliases never emit a phantom second tap', () => {
  const held = inputState();
  assert.deepEqual(
    templeIntent('Enter', 'down', held, 2000),
    { type: 'tap', sequence: 'single' },
  );
  assert.deepEqual(
    templeIntent('PrimaryClick', 'down', held, 2008),
    { type: 'consume' },
  );
  clearPendingTap(held);
  assert.deepEqual(
    templeIntent('Enter', 'up', held, 2420),
    { type: 'consume' },
  );
  assert.deepEqual(
    templeIntent('PrimaryClick', 'up', held, 2425),
    { type: 'consume' },
  );
});

test('single tap expires after the double-click window', () => {
  const state = inputState();
  assert.equal(registerTapSignal(state, 1000, 'Enter'), 'single');
  clearPendingTap(state);
  assert.equal(
    registerTapSignal(state, 1000 + DOUBLE_TAP_WINDOW_MS + 1, 'Enter'),
    'single',
  );
});

test('swipe up and down move focus once and consume key-up', () => {
  const state = inputState();
  assert.deepEqual(
    templeIntent('ArrowUp', 'down', state, 1000),
    { type: 'previous' },
  );
  assert.deepEqual(
    templeIntent('ArrowUp', 'up', state, 1050),
    { type: 'consume' },
  );
  assert.deepEqual(
    templeIntent({ code: 'SwipeDown' }, 'up', state, 2000),
    { type: 'next' },
  );
  assert.deepEqual(
    templeIntent({ code: 'ArrowDown', repeat: true }, 'down', state, 2100),
    { type: 'consume' },
  );
});

test('single temple swipe never double-fires on capacitive double-tick, paired aliases, duplicate down/up, or held repeat', () => {
  // 1. Capacitive strip fires two ArrowDown down+up pairs during one swipe (even when 2nd up lands past coalesce window)
  const capState = inputState();
  assert.deepEqual(templeIntent('ArrowDown', 'down', capState, 1000), { type: 'next' });
  assert.deepEqual(templeIntent('ArrowDown', 'up', capState, 1030), { type: 'consume' });
  assert.deepEqual(
    templeIntent('ArrowDown', 'down', capState, 1000 + DIRECTION_SIGNAL_COALESCE_MS - 20),
    { type: 'consume' },
  );
  assert.deepEqual(
    templeIntent('ArrowDown', 'up', capState, 1000 + DIRECTION_SIGNAL_COALESCE_MS + 40),
    { type: 'consume' },
  );
  // Deliberate second swipe after the coalesce window fires normally
  assert.deepEqual(
    templeIntent('ArrowDown', 'down', capState, 1000 + DIRECTION_SIGNAL_COALESCE_MS + 80),
    { type: 'next' },
  );
  assert.deepEqual(
    templeIntent('ArrowDown', 'up', capState, 1000 + DIRECTION_SIGNAL_COALESCE_MS + 110),
    { type: 'consume' },
  );

  // 2. Paired alias dispatch (ArrowDown + ArrowRight / SwipeDown) fires strictly once
  const aliasState = inputState();
  assert.deepEqual(templeIntent('ArrowDown', 'down', aliasState, 2000), { type: 'next' });
  assert.deepEqual(templeIntent('ArrowRight', 'down', aliasState, 2008), { type: 'consume' });
  assert.deepEqual(templeIntent('ArrowDown', 'up', aliasState, 2030), { type: 'consume' });
  assert.deepEqual(templeIntent('ArrowRight', 'up', aliasState, 2038), { type: 'consume' });
  assert.deepEqual(templeIntent('SwipeDown', 'up', aliasState, 2050), { type: 'consume' });

  // 3. Duplicate down (without repeat) and duplicate up-only events fire strictly once
  const dupState = inputState();
  assert.deepEqual(templeIntent('ArrowUp', 'down', dupState, 3000), { type: 'previous' });
  assert.deepEqual(templeIntent('ArrowUp', 'down', dupState, 3060), { type: 'consume' });
  assert.deepEqual(templeIntent('ArrowUp', 'up', dupState, 3100), { type: 'consume' });
  assert.deepEqual(templeIntent('ArrowUp', 'up', dupState, 3120), { type: 'consume' });

  const upOnlyState = inputState();
  assert.deepEqual(templeIntent('SwipeDown', 'up', upOnlyState, 4000), { type: 'next' });
  assert.deepEqual(templeIntent('ArrowDown', 'up', upOnlyState, 4120), { type: 'consume' });

  // 4. Opposite-direction swipe still responds immediately without waiting for same-direction cooldown
  const reverseState = inputState();
  assert.deepEqual(templeIntent('ArrowDown', 'down', reverseState, 5000), { type: 'next' });
  assert.deepEqual(templeIntent('ArrowDown', 'up', reverseState, 5030), { type: 'consume' });
  assert.deepEqual(templeIntent('ArrowUp', 'down', reverseState, 5100), { type: 'previous' });
  assert.deepEqual(templeIntent('ArrowUp', 'up', reverseState, 5130), { type: 'consume' });

  // 5. Long-held repeat refreshes down pair so final release does not trigger a second move
  const holdState = inputState();
  assert.deepEqual(templeIntent('ArrowDown', 'down', holdState, 6000), { type: 'next' });
  assert.deepEqual(templeIntent({ code: 'ArrowDown', repeat: true }, 'down', holdState, 7000), { type: 'consume' });
  assert.deepEqual(templeIntent('ArrowDown', 'up', holdState, 7400), { type: 'consume' });
});

test('isTempleTouchSignal detects GlobalHook and temple gestures while rejecting desktop shortcuts', () => {
  assert.equal(TEMP_TEMPLE_TIMEOUT_MS, 30_000);
  assert.equal(isTempleTouchSignal('GlobalHook'), true);
  assert.equal(isTempleTouchSignal({ code: 'GlobalHook', key: 'Unidentified' }), true);
  assert.equal(isTempleTouchSignal('ArrowDown'), true);
  assert.equal(isTempleTouchSignal('Enter'), true);
  assert.equal(isTempleTouchSignal('Backspace'), true);
  assert.equal(isTempleTouchSignal({ code: 'Space', key: ' ' }), false);
  assert.equal(isTempleTouchSignal({ code: 'NumpadEnter', key: 'Enter' }), false);
  assert.equal(isTempleTouchSignal({ code: 'KeyN', key: 'n' }), false);
  assert.equal(isTempleTouchSignal({ code: 'Digit1', key: '1' }), false);
});

test('double-tap aliases and Backspace return once without double-firing on long release, and up-only Backspace works', () => {
  const state = inputState();
  assert.deepEqual(
    templeIntent('Backspace', 'down', state, 1000),
    { type: 'back' },
  );
  // Long press (>260ms) release must still be consumed rather than firing back twice
  assert.deepEqual(
    templeIntent('Backspace', 'up', state, 1400),
    { type: 'consume' },
  );
  // Up-only Backspace or DoubleClick without preceding down triggers back once
  assert.deepEqual(
    templeIntent({ code: 'DoubleClick' }, 'up', state, 2000),
    { type: 'back' },
  );
  assert.deepEqual(
    templeIntent({ code: 'Backspace' }, 'up', state, 2500),
    { type: 'back' },
  );
});

test('missing key-up never locks out subsequent taps for 1200ms and quick tap after swipe is preserved', () => {
  const state = inputState();
  // Down-only Enter (no up event) still allows second tap after bounce window -> double-tap back
  assert.deepEqual(
    templeIntent('Enter', 'down', state, 1000),
    { type: 'tap', sequence: 'single' },
  );
  // Ultra-fast electrical bounce (<45ms) is ignored
  assert.deepEqual(
    templeIntent('Enter', 'down', state, 1020),
    { type: 'consume' },
  );
  // Real second tap at +150ms works instead of deadlocking for 1200ms
  assert.deepEqual(
    templeIntent('Enter', 'down', state, 1150),
    { type: 'tap', sequence: 'double' },
  );

  // Swipe followed 100ms later by up-only Enter is NOT swallowed
  const swipeState = inputState();
  assert.deepEqual(
    templeIntent('ArrowDown', 'down', swipeState, 3000),
    { type: 'next' },
  );
  assert.deepEqual(
    templeIntent('ArrowDown', 'up', swipeState, 3040),
    { type: 'consume' },
  );
  assert.deepEqual(
    templeIntent('Enter', 'up', swipeState, 3140),
    { type: 'tap', sequence: 'single' },
  );
});

test('focus movement wraps and recovers from an empty selection', () => {
  assert.equal(moveFocusIndex(0, 3, -1), 2);
  assert.equal(moveFocusIndex(2, 3, 1), 0);
  assert.equal(moveFocusIndex(-1, 3, 1), 1);
  assert.equal(moveFocusIndex(4, 3, -1), 2);
  assert.equal(moveFocusIndex(0, 0, 1), -1);
});

test('a screen can declare its default action', () => {
  const targets = [
    { id: 'back' },
    { id: 'confirm', default: true },
    { id: 'adjust' },
  ];
  assert.equal(findDefaultFocusIndex(targets), 1);
  assert.equal(findDefaultFocusIndex([]), -1);
});
