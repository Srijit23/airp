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
