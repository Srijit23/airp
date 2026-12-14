import test from 'node:test';
import assert from 'node:assert/strict';
import { vehicleState, advanceVehicle, wheelPose, MAX_SPEED, RADIUS } from '../src/vehicles/physics.js';
import { FixedClock } from '../src/gameplay/clock.js';
const open = { blocked: () => false };
function step(state, input, seconds, world = open, hz = 60) {
  const clock = new FixedClock();
  for (let i = 0; i < seconds * hz; i++)
    clock.tick(1 / hz, (h) => advanceVehicle(state, input, h, world));
  return state;
}
test('signed drivetrain brakes through zero, then reverses and stops on handbrake', () => {
  const s = vehicleState(0, 0, 0);
  step(s, { drive: 1 }, 2);
  assert.ok(s.z < -10 && s.speed > 10 && s.speed < MAX_SPEED);
  const speed = s.speed;
  step(s, { drive: -1 }, 0.5);
  assert.ok(s.speed > 0 && s.speed < speed);
  step(s, { drive: -1 }, 2);
  assert.ok(s.speed < 0 && s.speed >= -9);
  step(s, { brake: true }, 1);
  assert.equal(Math.abs(s.speed), 0);
});
test('steering respects speed, reversing direction, and a stationary chassis', () => {
  const left = step(vehicleState(0, 0, 0), { steer: 1, drive: 1 }, 1);
  const right = step(vehicleState(0, 0, 0), { steer: -1, drive: 1 }, 1);
  assert.ok(left.yaw > 0 && left.x < 0 && right.x > 0 && right.yaw < 0);
  assert.equal(left.x, -right.x);
  assert.ok(step(vehicleState(0, 0, 0), { steer: 1, drive: -1 }, 1).yaw < 0);
  assert.equal(step(vehicleState(0, 0, 0), { steer: 1 }, 2).yaw, 0);
  const fast = step(vehicleState(0, 0, 0), { drive: 1 }, 10);
  step(fast, { steer: 1 }, 1);
  assert.ok(fast.steer < left.steer * 0.4);
});
test('60 Hz simulation is render-rate independent and cannot pass a narrow obstacle', () => {
  const route = (hz) => step(vehicleState(0, 0, 0), { drive: 1, steer: 1 }, 4, open, hz);
  assert.deepEqual(route(30), route(144));
  const s = vehicleState(0, 0, 0);
  s.speed = MAX_SPEED;
  step(s, {}, 0.1, { blocked: (_, z) => z < -1 && z > -1.23 });
  assert.ok(s.z >= -1 && s.speed === 0);
});
test('all wheels roll with actual signed distance and only front wheels steer', () => {
  for (let i = 0; i < 4; i++) {
    const p = wheelPose(i, 0.3, RADIUS * 2 * Math.PI, 0);
    assert.ok(Math.abs(p.roll + 2 * Math.PI) < 1e-8);
    assert.ok(wheelPose(i, 0, -1, 0).roll > 0);
    assert.equal(p.heading > 0, i < 2);
  }
  assert.ok(wheelPose(0, 0.3, 4, 0.4).heading > wheelPose(1, 0.3, 4, 0.4).heading);
  assert.ok(wheelPose(2, 0.3, 4, 0.4).roll > wheelPose(3, 0.3, 4, 0.4).roll);
});

import { VehicleGround, suspend } from '../src/vehicles/ground.js';

test('wheel contacts follow grade and independent bank, and the suspension settles', () => {
  const ground = new VehicleGround({ height: (x, z) => 12 + 0.08 * x - 0.12 * z, blocked: () => false });
  const surface = ground.surface(0, 0, 0),
    s = vehicleState(0, 0, 0);
  suspend(s, surface, 0);
  assert.ok(Math.abs(Math.tan(s.pitch) - 0.12) < 1e-6);
  assert.ok(Math.abs(Math.tan(s.roll) - 0.08) < 1e-6);
  assert.ok(s.fr > s.fl && s.fl > s.rl);
  s.y += 0.3;
  for (let i = 0; i < 120; i++) suspend(s, surface, 1 / 60);
  assert.ok(Math.abs(s.y - 12) < 0.001 && Math.abs(s.vy) < 0.001);
});
test('swept bumper stops before a wall and a steep cross slope rejects placement', () => {
  const ground = new VehicleGround({ height: () => 0, blocked: (_, z) => z < -5 });
  const s = vehicleState(0, 0, 0);
  s.speed = 30;
  step(s, { drive: 1 }, 1, ground);
  assert.ok(s.impact && s.z > -3 && s.z < -2);
  assert.equal(s.speed, 0);
  ground.world.height = (x) => x;
  assert.equal(ground.blocked(0, 0, 0), true);
});
test('an obstructed driver side never becomes an exit point', () => {
  const w = new VehicleGround({ support: () => 0, steepAt: () => false, blocked: (x) => x < -1 });
  const s = vehicleState(0, 0, 0);
  assert.equal(w.safeExit(s, -1), null);
  assert.ok(w.safeExit(s, 1).x > 1.9);
  w.world.steepAt = () => true;
  assert.equal(w.safeExit(s, 1), null);
});

import { entrySide } from '../src/vehicles/transfer.js';
import { offset } from '../src/vehicles/physics.js';

test('entry follows both doors at any heading and rejects the hood, jumping and another level', () => {
  for (const yaw of [0, 1.2, -2.53, Math.PI]) {
    const car = vehicleState(-15, 14, yaw);
    for (const side of [-1, 1]) {
      const p = { ...offset(car, side * 2, -0.2), y: 0, grounded: true };
      assert.equal(entrySide(p, car), side);
      assert.equal(entrySide({ ...p, grounded: false }, car), 0);
      assert.equal(entrySide({ ...p, y: 3 }, car), 0);
      assert.equal(entrySide({ ...p, ...offset(car, 0, 2.9) }, car), 0);
    }
  }
});
