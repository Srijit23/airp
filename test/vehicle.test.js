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

test('torque builds progressively, coasting slows and braking holds zero before reverse', () => {
  const s = vehicleState(0, 0, 0);
  step(s, { drive: 1 }, 1 / 60);
  assert.ok(s.speed > 0 && s.acceleration < 1);
  step(s, { drive: 1 }, 5);
  const peak = s.speed;
  step(s, {}, 2);
  assert.ok(s.speed < peak && s.speed > peak - 2);
  let frames = 0;
  while (s.speed > 0 && frames++ < 240) advanceVehicle(s, { drive: -1 }, 1 / 60, open);
  assert.equal(s.speed, 0);
  const z = s.z;
  step(s, { drive: -1 }, 0.2);
  assert.equal(s.z, z);
  step(s, { drive: -1 }, 0.25);
  assert.ok(s.speed < 0 && s.z > z);
});
test('no creep on a grade, no feedback from brake dive, no handbrake spin at rest', () => {
  const a = vehicleState(0, 0, 0),
    b = vehicleState(0, 0, 0);
  a.grade = b.grade = 0.18;
  a.pitch = -0.11;
  step(a, {}, 2);
  assert.equal(a.z, 0);
  for (const s of [a, b]) step(s, { drive: 1 }, 5);
  assert.equal(a.speed, b.speed);
  for (const s of [a, b]) step(s, { steer: 1, drive: 1 }, 0.5);
  step(a, { steer: 1, brake: true }, 0.25);
  step(b, { steer: 1 }, 0.25);
  assert.ok(
    a.speed < b.speed && Math.abs(a.sideSpeed) > Math.abs(b.sideSpeed) && Math.abs(a.sideSpeed) < 2.3,
  );
  step(a, { steer: 1, brake: true }, 3);
  const yaw = a.yaw;
  step(a, { steer: 1, brake: true }, 1);
  assert.equal(a.speed, 0);
  assert.equal(a.yaw, yaw);
});

test('suspension stays centred on sustained climbs and descents at highway speed', () => {
  for (const slope of [-0.12, 0.12]) {
    const g = new VehicleGround({ height: (_, z) => -z * slope });
    const s = vehicleState(0, 0, 0);
    suspend(s, g.surface(0, 0, 0), 0);
    s.speed = 30;
    for (let i = 0; i < 120; i++) {
      s.z -= s.speed / 60;
      const road = g.surface(0, s.z, 0);
      suspend(s, road, 1 / 60);
      assert.ok(Math.abs(s.y - road.y) < 0.09);
    }
    assert.ok(Math.abs(s.y + s.z * slope) < 0.001 && Math.abs(s.vy - 30 * slope) < 0.001);
  }
});
test('a rejected contact cannot leak into suspension or spin wheels through a wall', () => {
  const g = new VehicleGround({ height: (_, z) => z * 0.02, blocked: (_, z) => z < -5 });
  const s = vehicleState(0, 0, 0);
  s.speed = MAX_SPEED;
  step(s, { drive: 1 }, 0.2, g);
  assert.ok(s.impact && s.acceleration === 0);
  assert.deepEqual(g.contact, g.surface(s.x, s.z, s.yaw));
  assert.equal(s.frontLeft, s.travel);
  const traveled = s.frontLeft;
  step(s, { drive: 1 }, 0.25, g);
  assert.equal(s.frontLeft, traveled);
});
test('steered tyres travel separate arcs and do not spin when steering at rest', () => {
  const s = step(vehicleState(0, 0, 0), { steer: 1 }, 1);
  assert.equal(s.frontLeft, 0);
  step(s, { steer: 1, drive: 1 }, 1);
  assert.ok(s.frontRight > s.frontLeft && s.frontRight > s.travel);
});
