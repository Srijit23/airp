import { plannedHalfSize, clamp } from '../data/world.js';
import { nearby } from '../roads/network.js';
import { WHEELBASE, TRACK, HALF_WIDTH, TAIL, NOSE, offset } from './physics.js';

const halfTrack = TRACK / 2,
  halfBase = WHEELBASE / 2;
const clearance = [0, NOSE - 0.15, -TAIL + 0.15];
const probes = [
  [0, 0],
  [0, 0.65],
  [0, -0.65],
  [0, 1.3],
  [0, -1.3],
];
for (let i = 0; i <= 6; i++) {
  const forward = -TAIL + 0.26 + (i * (NOSE + TAIL - 0.52)) / 6;
  probes.push([HALF_WIDTH - 0.26, forward], [0.26 - HALF_WIDTH, forward]);
  if (i === 0 || i === 6) probes.push([-0.29, forward], [0.29, forward]);
}

// Sample the rendered road and terrain. A fixed-size ring of overlapping
// capsule probes guards the swept perimeter, including the two overhangs.
export class VehicleGround {
  constructor(world) {
    this.world = world;
    this.scratch = {};
    this.accepted = {};
  }
  surface(x, z, yaw, out = {}) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const dx = c * halfTrack,
      dz = -s * halfTrack,
      fx = -s * halfBase,
      fz = -c * halfBase;
    const fl = (out.fl = this.world.height(x - dx + fx, z - dz + fz));
    const fr = (out.fr = this.world.height(x + dx + fx, z + dz + fz));
    const rl = (out.rl = this.world.height(x - dx - fx, z - dz - fz));
    const rr = (out.rr = this.world.height(x + dx - fx, z + dz - fz));
    out.pitch = Math.atan2(fl + fr - rl - rr, 2 * WHEELBASE);
    out.roll = Math.atan2(fr + rr - fl - rl, 2 * TRACK);
    out.y = (fl + fr + rl + rr) * 0.25;
    return out;
  }
  blocked(x, z, yaw) {
    if (Math.max(Math.abs(x), Math.abs(z)) > plannedHalfSize - 3) return true;
    const surface = this.surface(x, z, yaw, this.scratch);
    const { fl, fr, rl, rr, pitch, roll, y } = surface;
    if (Math.abs(pitch) > 0.46 || Math.abs(roll) > 0.41 || Math.abs(fl + rr - fr - rl) > 0.77)
      return true;
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      rise = Math.tan(pitch),
      bank = Math.tan(roll);
    for (const [a, b] of probes) {
      const px = x + c * a - s * b,
        pz = z - s * a - c * b;
      const floor = y + a * bank + b * rise;
      if (this.world.blocked(px, pz, floor)) return true;
    }
    // A high centre or a ledge ahead of the tyres can strike the underside.
    for (const b of clearance) {
      if (this.world.height(x - s * b, z - c * b) > y + b * rise + 0.36) return true;
    }
    // Never let a rejected substep replace the last accepted wheel heights.
    this.scratch = this.accepted;
    this.contact = this.accepted = surface;
    return false;
  }
  findRoad(p) {
    const candidates = [];
    for (const block of nearby(p.x, p.z)) {
      for (const q of block.pts) {
        const distance = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
        if (distance > 100 ** 2) continue;
        const yaw = Math.atan2(-q.dx, -q.dz);
        const heading = yaw + (Math.cos(yaw - p.yaw) < 0 ? Math.PI : 0);
        const lane = offset({ ...q, yaw: heading }, block.road.section.lane / 2, 0);
        candidates.push({ ...lane, yaw: heading, distance });
      }
    }
    return candidates
      .sort((a, b) => a.distance - b.distance)
      .find((q) => !this.blocked(q.x, q.z, q.yaw));
  }
}

// Wheel centres track contact independently. Damp the sprung mass, with a
// hard bump stop at 9 cm and limited droop when cresting a ridge.
export function suspend(s, ground, dt) {
  const { y, pitch, roll } = ground;
  s.grade = pitch;
  const pitchTarget = pitch + Math.min(0.033, Math.max(-0.038, s.acceleration * 0.003));
  const rollTarget = roll - s.speed * s.yawRate * 0.005;
  if (!dt) {
    s.y = y;
    s.pitch = pitch;
    s.roll = roll;
    s.vy = 0;
  } else {
    // Damp velocity relative to the road plane. A constant uphill speed
    // should not compress the springs, nor launch the car on a descent.
    const roadSpeed = s.speed * Math.tan(pitch) + s.sideSpeed * Math.tan(roll);
    const compression = y - roadSpeed * dt - s.y + 0.03;
    const force = compression * 327 - (s.vy - roadSpeed) * 30;
    s.vy += (force - 9.81) * dt;
    s.y += s.vy * dt;
    if (s.y < y - 0.09) {
      s.y = y - 0.09;
      s.vy = Math.max(roadSpeed, s.vy);
    } else if (s.y > y + 0.13) {
      s.y = y + 0.13;
      s.vy = Math.min(roadSpeed, s.vy);
    }
    // Bound the sprung body's angular speed through sharp grade hinges (e.g.
    // South Pass at z=1024). Keep the wheel contact plane unfiltered.
    s.pitch += clamp((pitchTarget - s.pitch) * (1 - Math.exp(-13 * dt)), -0.48 * dt, 0.48 * dt);
    s.roll += clamp((rollTarget - s.roll) * (1 - Math.exp(-11 * dt)), -0.55 * dt, 0.55 * dt);
  }
  s.fl = ground.fl;
  s.fr = ground.fr;
  s.rl = ground.rl;
  s.rr = ground.rr;
}
