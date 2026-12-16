import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera } from 'three';
import { VehicleController } from '../src/vehicles/controller.js';
import { FixedClock } from '../src/gameplay/clock.js';

function rig(height = () => 0) {
  const controls = { camera: new PerspectiveCamera(), keys: new Set(), height };
  const v = new VehicleController({
    controls,
    forest: { tiles: new Map() },
    places: { lots: [], cells: new Map() },
    streamer: {},
  });
  v.model = { root: new Group(), wheels: [] };
  v.place();
  v.camera(controls, 0);
  return { v, c: controls };
}
test('stalls cannot cause more than six ticks, poison interpolation or accumulate debt', () => {
  const clock = new FixedClock();
  let ticks = 0;
  const tick = () => ticks++;
  for (const dt of [1 / 120, NaN, Infinity, -0.02, 8, 0])
    assert.ok(Math.abs(clock.tick(dt, tick) - 0.5) < 1e-8);
  assert.equal(ticks, 6);
  clock.reset();
  assert.equal(clock.tick(0, tick), 0);
});
test('different render rates and mixed intervals integrate identical controls and interpolate independently', () => {
  const run = (intervals) => {
    const { v, c } = rig();
    for (const keys of [['KeyW'], ['KeyW', 'KeyA'], [], ['KeyS']]) {
      c.keys = new Set(keys);
      for (const dt of intervals) v.update(dt, c);
    }
    const before = { ...v.motion };
    v.render(0.25);
    assert.deepEqual(v.motion, before);
    for (const k of ['x', 'y', 'z', 'yaw', 'travel', 'fl', 'rr'])
      assert.ok(Math.abs(v.pose[k] - (v.previous[k] * 0.75 + v.motion[k] * 0.25)) < 1e-8);
    return v.motion;
  };
  const ref = run(Array(60).fill(1 / 60));
  for (const hz of [30, 45, 90, 120, 144]) assert.deepEqual(run(Array(hz).fill(1 / hz)), ref);
  assert.deepEqual(run(Array(10).fill([0.007, 0.018, 0.06, 0.015]).flat()), ref);
});

test('the chase distance stays fixed at speed under irregular frame intervals', () => {
  for (const hz of [30, 45, 60, 90, 144, 0]) {
    const { v, c } = rig();
    v.motion.speed = 30;
    c.keys.add('KeyW');
    for (let i = 0; i < 90; i++) {
      v.update(hz ? 1 / hz : [1 / 90, 1 / 30, 1 / 60, 1 / 60, 0.065][i % 5], c);
      assert.ok(Math.abs(c.camera.position.distanceTo(v.target) - v.cameraDistance) < 1e-7);
    }
    v.view = 1;
    v.update(0.016, c);
    assert.ok(v.reach > 5.25 && v.reach < 5.6);
  }
});
test('camera retracts before a wall and recovers monotonically without a snap', () => {
  const { v, c } = rig();
  const z = v.pose.z;
  v.world.solidProp = (_, pz) => pz > z + 2;
  v.camera(c, 0.016);
  assert.ok(c.camera.position.z < z + 2 && v.extension < 0.5);
  v.world.solidProp = () => false;
  for (let i = 0; i < 75; i++) {
    const prev = v.extension;
    v.camera(c, 0.016);
    assert.ok(v.extension > prev && v.extension - prev < 0.075 && v.extension <= 1);
  }
  assert.ok(v.extension > 0.99);
});

test('both sides of a streaming seam must have pavement, terrain and collision records', () => {
  const { v } = rig();
  v.motion.x = -1;
  v.motion.z = 21;
  const e = v.engine;
  e.streamer.tiles = new Map([
    ['-1,0', { n: 32 }],
    ['0,0', { n: 16 }],
  ]);
  e.forest.wanted = new Set(['0,0']);
  e.roads = { manifest: { '0,0': { base: 'road', detail: 'posts' } }, meshes: new Map([['road', {}]]) };
  assert.equal(v.ready(), false);
  e.streamer.tiles.get('0,0').n = 32;
  assert.equal(v.ready(), false);
  e.forest.tiles.set('0,0', {});
  assert.equal(v.ready(), false);
  e.roads.meshes.set('posts', {});
  assert.equal(v.ready(), true);
  e.streamer.tiles.delete('-1,0');
  assert.equal(v.ready(), false);
});
