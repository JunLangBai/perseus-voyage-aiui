import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOUBLE_TAP_WINDOW_MS,
  clearPendingTap,
  createTempleInputState,
  findDefaultFocusIndex,
  moveFocusIndex,
  registerTapSignal,
  templeGesture,
  templeIntent,
} from '../interaction/temple.js';

function inputState() {
  return createTempleInputState();
}

test('temple input aliases map concrete gestures and ignore raw GlobalHook touch signals', () => {
  assert.equal(templeGesture('GlobalHook'), null);
  assert.equal(templeGesture('Enter'), 'tap');
  assert.equal(templeGesture('PrimaryClick'), 'tap');
  assert.equal(templeGesture({ code: 'SwipeUp' }), 'previous');
  assert.equal(templeGesture({ code: 'ArrowDown' }), 'next');
  assert.equal(templeGesture({ code: 'DoubleTap' }), 'back');
  assert.equal(templeGesture({ code: 'Backspace' }), 'back');
});

test('desktop keyboard shortcuts are rejected and not treated as glasses controls', () => {
  for (const code of ['Space', 'Escape', 'NumpadEnter', 'ArrowLeft', 'ArrowRight', 'KeyN']) {
    assert.equal(templeGesture({ code }), null, `expected ${code} to be ignored`);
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

test('double-tap aliases and Backspace return immediately with deduplication', () => {
  const state = inputState();
  assert.deepEqual(
    templeIntent('Backspace', 'down', state, 1000),
    { type: 'back' },
  );
  assert.deepEqual(
    templeIntent('Backspace', 'up', state, 1050),
    { type: 'consume' },
  );
  assert.deepEqual(
    templeIntent({ code: 'DoubleClick' }, 'up', state, 2000),
    { type: 'back' },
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
