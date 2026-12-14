import { plannedHalfSize } from '../data/world.js';
import { nearby } from '../roads/network.js';
import { WHEELBASE, TRACK, HALF_WIDTH, TAIL, NOSE, offset } from './physics.js';

const halfTrack = TRACK / 2,
  halfBase = WHEELBASE / 2;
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

// Sample the same triangles as the player. A fixed-size ring of overlapping
// capsule probes guards the swept perimeter, including the two overhangs.
export class VehicleGround {
  constructor(world) {
    this.world = world;
  }
  surface(x, z, yaw) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const contact = (a, b) => this.world.height(x + c * a - s * b, z - s * a - c * b);
    const fl = contact(-halfTrack, halfBase),
      fr = contact(halfTrack, halfBase);
    const rl = contact(-halfTrack, -halfBase),
      rr = contact(halfTrack, -halfBase);
    const pitch = Math.atan2(fl + fr - rl - rr, 2 * WHEELBASE);
    const roll = Math.atan2(fr + rr - fl - rl, 2 * TRACK);
    return { fl, fr, rl, rr, pitch, roll, y: (fl + fr + rl + rr) / 4 };
  }
  blocked(x, z, yaw) {
    if (Math.max(Math.abs(x), Math.abs(z)) > plannedHalfSize - 3) return true;
    const surface = this.surface(x, z, yaw);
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
      if (this.world.blocked(px, pz, floor, true)) return true;
    }
    // A high centre or a ledge ahead of the tyres can strike the underside.
    for (const b of [0, NOSE - 0.15, -TAIL + 0.15]) {
      if (this.world.height(x - s * b, z - c * b) > y + b * rise + 0.36) return true;
    }
    this.contact = surface;
    return false;
  }
  safeExit(p, side) {
    const out = offset(p, side * 2.06, -0.28);
    const y = this.world.support(out.x, out.z);
    if (Math.abs(y - p.y) > 0.44 || this.world.steepAt(out.x, out.z)) return null;
    // The door sweeps out from the A-pillar. Reserve the opening as well as the landing.
    for (const [a, b] of [
      [2.06, -0.28],
      [1.55, -0.22],
      [1.72, 0.34],
      [2.13, 0.48],
      [2.36, 0.23],
    ]) {
      const q = offset(p, side * a, b);
      if (this.world.blocked(q.x, q.z, y, true)) return null;
    }
    return { ...out, y, side };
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
  const pitchTarget = pitch + Math.min(0.033, Math.max(-0.038, s.acceleration * 0.003));
  const rollTarget = roll - s.speed * s.yawRate * 0.005;
  if (!dt) {
    s.y = y;
    s.pitch = pitch;
    s.roll = roll;
    s.vy = 0;
  } else {
    const compression = y - s.y + 0.03;
    const force = Math.max(0, compression * 327 - s.vy * 26);
    s.vy += (force - 9.81) * dt;
    s.y += s.vy * dt;
    if (s.y < y - 0.09) {
      s.y = y - 0.09;
      s.vy = Math.max(0, s.vy);
    }
    s.pitch += (pitchTarget - s.pitch) * (1 - Math.exp(-13 * dt));
    s.roll += (rollTarget - s.roll) * (1 - Math.exp(-11 * dt));
  }
  for (const key of ['fl', 'fr', 'rl', 'rr']) s[key] = ground[key];
}
