import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIDGE_CONFIG,
  BRIDGE_ZONES,
  bridgeTrackOffsetPx,
  bridgeZoneIndex,
  getBridgeZoneMeta,
  isBridgeZone,
  normalizeBridgeZone,
  stepBridgeZone,
} from '../interaction/bridge-spatial.js';

test('bridge zones expose horizontal 3-pane indices and pixel track offsets for smooth slide animation', () => {
  assert.deepEqual(BRIDGE_ZONES, ['bridge-left', 'bridge-center', 'bridge-right']);
  assert.equal(bridgeZoneIndex('bridge-left'), 0);
  assert.equal(bridgeZoneIndex('bridge-center'), 1);
  assert.equal(bridgeZoneIndex('bridge-right'), 2);

  assert.equal(bridgeTrackOffsetPx('bridge-left', 456), 0);
  assert.equal(bridgeTrackOffsetPx('bridge-center', 456), -456);
  assert.equal(bridgeTrackOffsetPx('bridge-right', 456), -912);
  assert.ok(BRIDGE_CONFIG.transitionMs > 0);
});

test('bridge zone normalization, metadata, and stepping work without any head-yaw requirement', () => {
  assert.equal(isBridgeZone('bridge-left'), true);
  assert.equal(isBridgeZone('starfield'), false);
  assert.equal(normalizeBridgeZone('overview'), 'bridge-left');
  assert.equal(normalizeBridgeZone('fleet'), 'bridge-right');
  assert.equal(normalizeBridgeZone('unknown', 'bridge-center'), 'bridge-center');

  assert.equal(getBridgeZoneMeta('bridge-left').shortLabel, '左舷总览');
  assert.equal(getBridgeZoneMeta('bridge-center').shortLabel, '中枢星盘');
  assert.equal(getBridgeZoneMeta('bridge-right').shortLabel, '右舷舰队');

  assert.equal(stepBridgeZone('bridge-left', 1), 'bridge-center');
  assert.equal(stepBridgeZone('bridge-center', 1), 'bridge-right');
  assert.equal(stepBridgeZone('bridge-right', 1), 'bridge-right');
  assert.equal(stepBridgeZone('bridge-right', 1, { wrap: true }), 'bridge-left');
  assert.equal(stepBridgeZone('bridge-left', -1, { wrap: true }), 'bridge-right');
});
