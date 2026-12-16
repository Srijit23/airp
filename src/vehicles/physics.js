// The midpoint of the two axles is the origin. Positive steer turns left,
// local +X is right and the nose is -Z. All lengths are in metres.
export const TRACK = 1.958;
export const WHEELBASE = 2.8;
export const RADIUS = 0.384;
export const HALF_WIDTH = 1.13;
export const NOSE = 2.33;
export const TAIL = 2.03;
export const MAX_SPEED = 250 / 3.6;
const MASS = 1430,
  GRAVITY = 9.81;
const drag = (v, d) => Math.sign(v) * Math.max(0, Math.abs(v) - d);

export function vehicleState(x, z, yaw) {
  return {
    x,
    z,
    yaw,
    speed: 0,
    grade: 0,
    throttle: 0,
    pressure: 0,
    shiftDelay: 0,
    steer: 0,
    sideSpeed: 0,
    yawRate: 0,
    travel: 0,
    frontLeft: 0,
    frontRight: 0,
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

  // Speed-sensitive steering rack. Faster return to centre limits overshoot
  // after releasing a key, without snapping the front wheels straight.
  const lock = 0.56 / (1 + (speed / 8.5) ** 1.95);
  const target = (input.steer || 0) * lock;
  const response = !target ? 13 : 1.18 * (target * s.steer < 0 ? 13 : 9);
  s.steer += (target - s.steer) * (1 - Math.exp(-response * dt));

  // An opposing pedal first acts as a service brake. A deliberate hold at
  // rest engages the other gear. Lifting and pressing again is also explicit.
  if (!drive || s.brake) s.shiftDelay = 0;
  if (stopping) s.shiftDelay = 0.25;
  const holding = !v && s.shiftDelay > 0;
  if (holding) s.shiftDelay = Math.max(0, s.shiftDelay - dt);
  const braking = s.brake || stopping || holding;
  s.pressure = braking ? 1 - (1 - s.pressure) * Math.exp(-17 * dt) : 0;
  if (braking || drive * s.throttle < 0) s.throttle = 0;
  else s.throttle += (drive - s.throttle) * (1 - Math.exp(-(drive ? 9 : 22) * dt));

  // Keep low-speed torque unchanged and enough forward thrust to overcome drag at 250 km/h.
  const falloff = 1 + (speed / 23) ** 2;
  const force = s.throttle * (s.throttle < 0 ? 5600 / falloff : Math.max(3400, 9500 / falloff));
  // Brake dive and body roll are visual responses, never the road gradient.
  const grade = -GRAVITY * Math.sin(s.grade);
  const resistance = 0.26 + (0.5 * 1.225 * 0.74 * v * v) / MASS;
  if (braking) {
    s.speed = drag(v, (s.brake ? 12 : 11.2 * s.pressure) * dt);
  } else {
    s.speed = drag(v + dt * (force / MASS + grade), dt * resistance);
    if ((!drive && (speed < 0.08 || s.speed * v <= 0)) || (drive && s.speed * drive < 0)) s.speed = 0;
  }
  s.speed = Math.min(MAX_SPEED, Math.max(-9, s.speed));
  s.acceleration = (s.speed - v) / dt;

  // The state follows the axle midpoint. Resolve the rear rolling constraint
  // at low speed and bound yaw and lateral slip by available tyre grip.
  const grip = s.brake ? 0.68 : stopping ? 0.78 : 0.94;
  const maxRate = (GRAVITY * grip) / Math.max(speed, 1);
  const desired = (Math.tan(s.steer) * s.speed) / WHEELBASE;
  const yawRate = Math.max(-maxRate, Math.min(maxRate, desired));
  s.yawRate += (yawRate - s.yawRate) * (1 - Math.exp(-13 * dt));
  const slip = s.speed * s.yawRate * (s.brake ? 0.31 : 0.055);
  const lateral = slip - (WHEELBASE * s.yawRate) / 2;
  s.sideSpeed += (lateral - s.sideSpeed) * (1 - Math.exp(-(s.brake ? 6 : 16) * dt));
  if (!s.speed) {
    s.yawRate = 0;
    s.sideSpeed = 0;
    return;
  }
  const n = Math.max(1, Math.ceil((Math.hypot(s.speed, s.sideSpeed) * dt) / 0.21));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    let dyaw = s.yawRate * h;
    const mid = s.yaw + dyaw / 2,
      c = Math.cos(mid),
      sn = Math.sin(mid);
    const dx = (s.sideSpeed * c - s.speed * sn) * h;
    const dz = -(s.speed * c + s.sideSpeed * sn) * h;
    let part = 1;
    if (world.blocked(s.x + dx, s.z + dz, s.yaw + dyaw)) {
      // Refine a hit instead of leaving up to 21 cm of empty space. Without
      // this, held throttle repeatedly relaunches the car into the same wall.
      s.impact = true;
      let high = 1;
      part = 0;
      const length = Math.hypot(dx, dz);
      while ((high - part) * length > 0.0001) {
        const mid = (part + high) * 0.5;
        if (world.blocked(s.x + dx * mid, s.z + dz * mid, s.yaw + dyaw * mid)) high = mid;
        else part = mid;
      }
    }
    s.x += dx * part;
    s.z += dz * part;
    dyaw *= part;
    s.yaw += dyaw;
    // Accumulate only accepted travel. Each front tyre traces a longer arc
    // than its rear partner, including when backing through a turn.
    const distance = (s.speed * h * part) / Math.cos(s.grade);
    const cross = dyaw * WHEELBASE;
    const direction = Math.sign(distance);
    s.frontLeft += direction * Math.hypot(distance - TRACK * 0.5 * dyaw, cross);
    s.frontRight += direction * Math.hypot(distance + TRACK * 0.5 * dyaw, cross);
    s.travel += distance;
    s.turnDistance += dyaw;
    if (s.impact) {
      s.throttle = s.acceleration = 0;
      s.speed = s.sideSpeed = s.yawRate = 0;
      break;
    }
  }
}

// Inner front wheel turns more tightly. Radius and offset use the imported
// wheel centres, including the difference in distance travelled on each side.
export function wheelPose(index, steer, travel, turnDistance, out = {}, frontTravel) {
  const side = index % 2 === 0 ? -TRACK / 2 : TRACK / 2;
  const tan = Math.tan(steer);
  const heading = index < 2 ? Math.atan2(WHEELBASE * tan, WHEELBASE + side * tan) : 0;
  out.heading = heading;
  out.roll = -(frontTravel ?? travel + side * turnDistance) / RADIUS;
  return out;
}
