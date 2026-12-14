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
