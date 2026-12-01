import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { PLANETS } from '../game/content.js';
import { createDefaultState, startGame } from '../game/engine.js';
import {
  buildStarfieldModel,
  orderedStarfieldPlanets,
  planetSectorIndex,
  sectorPlanets,
  STARFIELD_SECTORS,
  starfieldTrackOffsetPx,
} from '../interaction/starfield.js';
import { buildGazeTargets, DEFAULT_VIEWPORT } from '../ui/gaze-layout.js';

const START = Date.UTC(2026, 10, 29, 9, 0, 0);

function startedState() {
  return startGame(createDefaultState(START), 'tide-3', START).state;
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y
  );
}

test('all 10 planets split cleanly into two 5-planet sectors with zero node overlap and smooth horizontal track offset', () => {
  assert.equal(PLANETS.length, 10);
  assert.equal(STARFIELD_SECTORS.length, 2);
  assert.equal(sectorPlanets(0).length, 5);
  assert.equal(sectorPlanets(1).length, 5);

  const ordered = orderedStarfieldPlanets();
  assert.equal(ordered.length, 10);
  assert.equal(ordered[0].id, 'tide-3');
  assert.equal(ordered.at(-1).id, 'heavy-wall-fortress');
  assert.equal(planetSectorIndex('tide-3'), 0);
  assert.equal(planetSectorIndex('heavy-wall-fortress'), 1);

  assert.equal(starfieldTrackOffsetPx(0, 456), 0);
  assert.equal(starfieldTrackOffsetPx(1, 456), -456);

  const state = startedState();
  for (const sectorIndex of [0, 1]) {
    const model = buildStarfieldModel(state, {
      sectorIndex,
      stageWidth: 456,
      stageHeight: 230,
      isGazeMode: true,
    });
    const nodes = model.activeNodes;
    assert.equal(nodes.length, 5);

    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      assert.ok(n.x >= 0 && n.x + n.width <= 456, `${n.id} X out of stage bounds`);
      assert.ok(n.y >= 0 && n.y + n.height <= 230, `${n.id} Y out of stage bounds`);
      for (let j = i + 1; j < nodes.length; j += 1) {
        assert.equal(
          rectsOverlap(nodes[i], nodes[j]),
          false,
          `starfield nodes overlap in sector ${sectorIndex}: ${nodes[i].id} & ${nodes[j].id}`,
        );
      }
    }
  }
});

test('starfield target card reflects focused planet summary for gaze and temple cues', () => {
  const state = startedState();
  const gazeModel = buildStarfieldModel(state, {
    sectorIndex: 0,
    focusedPlanetId: 'moon-mirror-port',
    isGazeMode: true,
  });
  assert.equal(gazeModel.focusedPlanetId, 'moon-mirror-port');
  assert.match(gazeModel.targetCardLine, /月镜港/);
  assert.match(gazeModel.targetCardLine, /停留进入/);

  const templeModel = buildStarfieldModel(state, {
    sectorIndex: 0,
    focusedPlanetId: 'moon-mirror-port',
    isGazeMode: false,
  });
  assert.match(templeModel.targetCardLine, /单击进入/);

  // Heavy Wall Fortress always exposes its recommended fleet count (荐500) even when unfocused
  // and uses a standard Geometric Shapes symbol (◆) instead of Dingbats.
  const outerModel = buildStarfieldModel(state, {
    sectorIndex: 1,
    focusedPlanetId: '',
    isGazeMode: true,
  });
  const fortress = outerModel.outerNodes.find((n) => n.id === 'heavy-wall-fortress');
  assert.ok(fortress);
  assert.equal(fortress.focused, false);
  assert.equal(fortress.shortTag, '荐500');
  assert.equal(fortress.symbol, '◆');
  assert.match(outerModel.targetCardLine, /需殖民40舰|推荐\d+舰/);
});

test('all interactive screens produce in-bounds, non-overlapping gaze hit boxes on 480x352 canvas', () => {
  const state = startedState();
  const screens = [
    { screen: 'menu', ui: { menuStarted: true } },
    { screen: 'tutorial', ui: { tutorialIndex: 0 } },
    { screen: 'voice-commands', ui: { voiceCommandPageIndex: 0 } },
    { screen: 'opening', ui: {} },
    { screen: 'bridge-left', ui: {} },
    { screen: 'bridge-center', ui: {} },
    { screen: 'bridge-right', ui: {} },
    { screen: 'starfield', ui: { starfieldSector: 0 } },
    { screen: 'starfield', ui: { starfieldSector: 1 } },
    { screen: 'planet', ui: { selectedPlanetId: 'moon-mirror-port' } },
    { screen: 'colonize', ui: { colonizeCanStart: true } },
    { screen: 'mail', ui: {} },
    { screen: 'mail-detail', ui: { activeEvent: state.pendingEvents[0], activeEventId: state.pendingEvents[0].id } },
    { screen: 'trade', ui: {} },
    { screen: 'expedition', ui: { investment: 50 } },
    { screen: 'travel', ui: {} },
    { screen: 'result', ui: {} },
  ];

  for (const entry of screens) {
    const boxes = buildGazeTargets(entry.screen, state, entry.ui, DEFAULT_VIEWPORT);
    assert.ok(boxes.length > 0, `${entry.screen} must expose gaze targets`);
    for (let i = 0; i < boxes.length; i += 1) {
      const a = boxes[i];
      assert.ok(a.x >= 0 && a.x + a.width <= DEFAULT_VIEWPORT.width, `${entry.screen}:${a.id} X out of 480px viewport`);
      assert.ok(a.y >= 0 && a.y + a.height <= DEFAULT_VIEWPORT.height, `${entry.screen}:${a.id} Y out of 352px viewport`);
      assert.ok(a.width >= 60 && a.height >= 24, `${entry.screen}:${a.id} too small for comfortable gaze dwell`);
      for (let j = i + 1; j < boxes.length; j += 1) {
        assert.equal(
          rectsOverlap(a, boxes[j]),
          false,
          `gaze hit boxes overlap on ${entry.screen}: ${a.id} vs ${boxes[j].id}`,
        );
      }
    }
  }
});

test('2.5D starfield exposes far/mid/near depth grading, in-bounds drop footprints, and lightweight static PNG backdrops', () => {
  const state = startedState();
  const model = buildStarfieldModel(state, {
    sectorIndex: 0,
    stageWidth: 456,
    stageHeight: 232,
    focusedPlanetId: 'moon-mirror-port',
    isGazeMode: true,
  });

  const farNodes = model.innerNodes.filter((n) => n.depthLayer === 'far');
  const midNodes = model.innerNodes.filter((n) => n.depthLayer === 'mid');
  const nearNodes = model.innerNodes.filter((n) => n.depthLayer === 'near');
  assert.equal(farNodes.length, 2);
  assert.equal(midNodes.length, 1);
  assert.equal(nearNodes.length, 2);
  assert.ok(nearNodes[0].width > midNodes[0].width && midNodes[0].width > farNodes[0].width);
  assert.ok(nearNodes[0].footprintRx > midNodes[0].footprintRx && midNodes[0].footprintRx > farNodes[0].footprintRx);

  const root = path.resolve(import.meta.dirname, '..');
  for (const node of [...model.innerNodes, ...model.outerNodes]) {
    assert.ok(node.footprintY > node.bottomY, `${node.id} footprint must lie below floating node`);
    assert.ok(node.footprintY < 232, `${node.id} footprint must remain inside stage height`);
    assert.match(node.holoIcon, /^\/assets\/icons\/iso-planet-.*\.png$/);
    const iconFile = path.join(root, node.holoIcon.slice(1));
    assert.ok(existsSync(iconFile), `missing icon asset: ${node.holoIcon}`);
    assert.ok(statSync(iconFile).size <= 2048, `icon too large for Rokid Glasses: ${node.holoIcon}`);
  }

  for (const hudAsset of [
    'assets/hud/cockpit-frame.png',
    'assets/hud/starfield-disc-inner.png',
    'assets/hud/starfield-disc-outer.png',
  ]) {
    const filePath = path.join(root, hudAsset);
    assert.ok(existsSync(filePath), `missing static HUD backdrop: ${hudAsset}`);
    assert.ok(statSync(filePath).size <= 8192, `HUD backdrop too large for Rokid Glasses: ${hudAsset}`);
  }

  for (let i = 1; i <= 7; i += 1) {
    const slideAsset = `assets/tutorial/slide-0${i}.png`;
    const filePath = path.join(root, slideAsset);
    assert.ok(existsSync(filePath), `missing tutorial PNG slide: ${slideAsset}`);
    assert.ok(statSync(filePath).size <= 20480, `tutorial PNG too large for Rokid Glasses: ${slideAsset}`);
  }

  // Distinct spatial formations between inner and outer sectors so switching feels genuinely spatial.
  const distinctPositions = model.innerNodes.filter(
    (node, idx) => Math.abs(node.x - model.outerNodes[idx].x) > 15 || Math.abs(node.y - model.outerNodes[idx].y) > 15,
  );
  assert.ok(distinctPositions.length >= 3, 'inner and outer sectors must use distinct spatial formations');
});
