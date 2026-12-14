// The midpoint of the two axles is the origin. Positive steer turns left,
// local +X is right and the nose is -Z. All lengths are in metres.
export const TRACK = 1.958;
export const WHEELBASE = 2.8;
export const RADIUS = 0.384;
export const HALF_WIDTH = 1.13;
export const NOSE = 2.33;
export const TAIL = 2.03;
export const MAX_SPEED = 37;
const MASS = 1430,
  GRAVITY = 9.81;
const drag = (v, d) => Math.sign(v) * Math.max(0, Math.abs(v) - d);

export function vehicleState(x, z, yaw) {
  return {
    x,
    z,
    yaw,
    speed: 0,
    steer: 0,
    sideSpeed: 0,
    yawRate: 0,
    travel: 0,
    impact: false,
    brake: false,
    pitch: 0,
    roll: 0,
    y: 0,
    vy: 0,
    acceleration: 0,
    turnDistance: 0,
  };
}
export function offset(p, lateral, forward) {
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw);
  return { x: p.x + c * lateral - s * forward, z: p.z - s * lateral - c * forward };
}

export function advanceVehicle(s, input, dt, world) {
  const v = s.speed,
    speed = Math.abs(v);
  const drive = input.drive || 0;
  const stopping = drive * v < 0;
  s.brake = !!input.brake;
  s.impact = false;
  const lock = 0.57 / (1 + (speed / 8.7) ** 1.85);
  s.steer += ((input.steer || 0) * lock - s.steer) * (1 - Math.exp(-10 * dt));
  // Engine force falls off toward the limiter. Service brakes work in either
  // direction and must bring the chassis to rest before engaging reverse.
  const force = (drive * (drive < 0 ? 5600 : 9500)) / (1 + (speed / 23) ** 2);
  const grade = -GRAVITY * Math.sin(s.pitch);
  const resistance = 0.26 + (0.5 * 1.225 * 0.74 * v * v) / MASS;
  if (stopping || s.brake) {
    s.speed = drag(v, (s.brake ? 12 : 10) * dt);
  } else {
    s.speed = drag(v + dt * (force / MASS + grade), dt * resistance);
    if (!drive && speed < 0.08 && Math.abs(grade) < 1.45) s.speed = 0;
  }
  s.speed = Math.min(MAX_SPEED, Math.max(-9, s.speed));
  s.acceleration = (s.speed - v) / dt;
  const grip = s.brake ? 0.53 : 0.94;
  const maxRate = (GRAVITY * grip) / Math.max(speed, 1);
  const desired = (Math.tan(s.steer) * s.speed) / WHEELBASE;
  const yawRate = Math.max(-maxRate, Math.min(maxRate, desired));
  s.yawRate += (yawRate - s.yawRate) * (1 - Math.exp(-11 * dt));
  const slip = s.speed * s.yawRate;
  s.sideSpeed += (slip - s.sideSpeed * (s.brake ? 3.5 : 13)) * dt;
  if (!s.speed) {
    s.yawRate = 0;
    s.sideSpeed = 0;
    return;
  }
  const n = Math.max(1, Math.ceil((Math.hypot(s.speed, s.sideSpeed) * dt) / 0.21));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const dyaw = s.yawRate * h;
    const mid = s.yaw + dyaw / 2,
      c = Math.cos(mid),
      sn = Math.sin(mid);
    const x = s.x + (s.sideSpeed * c - s.speed * sn) * h;
    const z = s.z - (s.speed * c + s.sideSpeed * sn) * h;
    if (world.blocked(x, z, s.yaw + dyaw)) {
      s.impact = true;
      s.speed = s.sideSpeed = s.yawRate = 0;
      break;
    }
    s.x = x;
    s.z = z;
    s.yaw += dyaw;
    s.travel += s.speed * h;
    s.turnDistance += dyaw;
  }
}

// Inner front wheel turns more tightly. Radius and offset use the imported
// wheel centres, including the difference in distance travelled on each side.
export function wheelPose(index, steer, travel, turnDistance) {
  const side = index % 2 === 0 ? -TRACK / 2 : TRACK / 2;
  const tan = Math.tan(steer);
  const heading = index < 2 ? Math.atan2(WHEELBASE * tan, WHEELBASE + side * tan) : 0;
  const roll = -(travel + side * turnDistance) / RADIUS;
  return { heading, roll };
}
