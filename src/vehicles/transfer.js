import { Quaternion, Vector3 } from 'three';
import { lerp, turn } from '../gameplay/clock.js';
import { boom } from '../player/boom.js';
import { offset } from './physics.js';

const smooth = (t, a, b) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const yAxis = new Vector3(0, 1, 0);

// Adapt Maya's recorded chair performance to the lower, reclined central seat.
// Work from the sampled pose every time so correction never accumulates.
class DriverPose {
  constructor(player) {
    this.player = player;
    this.base = new Map();
    this.bones = new Map();
    player.model.traverse((node) => {
      if (node.isBone) this.bones.set(node.name, node);
    });
  }
  restore() {
    for (const [bone, q] of this.base) bone.quaternion.copy(q);
    this.base.clear();
  }
  aim(name, end, direction, amount) {
    const bone = this.bones.get(name),
      child = this.bones.get(end);
    const parent = bone.parent.getWorldQuaternion(new Quaternion()).invert();
    const from =
      child.parent === bone || !name.startsWith('calf_')
        ? child
            .getWorldPosition(new Vector3())
            .sub(bone.getWorldPosition(new Vector3()))
            .normalize()
            .applyQuaternion(parent)
        : yAxis.clone().applyQuaternion(bone.quaternion);
    const to = new Vector3(...direction)
      .normalize()
      .applyQuaternion(this.player.root.quaternion)
      .applyQuaternion(parent);
    this.base.set(bone, bone.quaternion.clone());
    bone.quaternion.premultiply(
      new Quaternion().slerp(new Quaternion().setFromUnitVectors(from, to), amount),
    );
  }
  sample(t, dt) {
    this.restore();
    const p = this.player;
    p.animation.seat(smooth(t, 0.13, 0.66), dt);
    const sit = smooth(t, 0.3, 0.54);
    const recline = smooth(t, 0.67, 0.85);
    // Tuck the head through the opening first, then lean into the seat back.
    this.aim('spine_01', 'spine_03', [0, 1, lerp(1.65, -0.76, recline)], sit);
    this.aim('neck_01', 'head', [0, 1, 0.14], sit);
    for (const [side, sign] of [
      ['l', 1],
      ['r', -1],
    ]) {
      this.aim('thigh_' + side, 'calf_' + side, [sign * 0.07, 0.36, 1], sit);
      this.aim('calf_' + side, 'foot_' + side, [sign * 0.04, -0.46, 1], sit);
      this.aim('upperarm_' + side, 'lowerarm_' + side, [sign * 0.1, -0.72, 1], sit);
      this.aim('lowerarm_' + side, 'hand_' + side, [-sign * 0.26, 0.29, 1], sit);
    }
    p.animation.followAnkles();
  }
}

export function entrySide(player, car) {
  if (!player?.grounded || Math.abs(player.y - car.y) > 0.65) return 0;
  for (const side of [-1, 1]) {
    const q = offset(car, side * 1.95, -0.25);
    if (Math.hypot(q.x - player.x, q.z - player.z) < 1.36) return side;
  }
  return 0;
}

export class DoorTransfer {
  constructor(vehicle, c, entering, landing) {
    this.entering = entering;
    this.landing = landing;
    this.elapsed = 0;
    this.pose = vehicle.pose ??= new DriverPose(c.player);
    this.start = entering
      ? c.player.root.position.clone()
      : new Vector3(landing.x, landing.y, landing.z);
    this.heading = entering ? c.player.heading : vehicle.motion.yaw + Math.PI;
    this.startCamera = c.camera.position.clone();
    this.startTarget = entering ? c.player.focus.clone() : vehicle.target.clone();
    c.keys.clear();
    c.jumpQueued = false;
    const s = vehicle.motion;
    s.speed = s.yawRate = s.sideSpeed = 0;
    vehicle.orbit = 0;
    vehicle.cameraYaw = s.yaw;
  }
  update(v, c, dt) {
    this.elapsed += dt;
    const u = Math.min(1, this.elapsed / 1.85);
    const t = this.entering ? u : 1 - u;
    const player = c.player,
      car = v.model.root,
      side = this.landing.side;
    const door = v.model.doors[side === -1 ? 0 : 1];
    const open = smooth(t, 0.15, 0.38) * (1 - smooth(t, 0.76, 0.98));
    door.rotation.y = side * open * 1.11;
    const fold = smooth(t, 0.34, 0.54),
      inside = smooth(t, 0.34, 0.81);
    const slot = offset(v.motion, side * 1.86, -0.64);
    const pos = player.root.position;
    pos.copy(this.start).lerp(new Vector3(slot.x, this.landing.y, slot.z), smooth(t, 0, 0.24));
    // Clear the sill, then slide the pelvis across the seat and bring in the feet.
    const seat = new Vector3(0, -0.24, -0.59).applyQuaternion(car.quaternion).add(car.position);
    pos.x = lerp(pos.x, seat.x, inside);
    pos.z = lerp(pos.z, seat.z, smooth(t, 0.32, 0.77));
    // Duck under the roof rail while changing from a forward lean to reclined.
    const tuck = smooth(t, 0.674, 0.76) * (1 - smooth(t, 0.76, 0.84));
    pos.y = lerp(pos.y, seat.y, fold) - 0.105 * tuck;
    const heading = turn(this.heading, v.motion.yaw + Math.PI, smooth(t, 0, 0.35));
    player.root.quaternion.setFromAxisAngle(yAxis, heading);
    player.root.quaternion.slerp(
      car.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(yAxis, Math.PI)),
      inside,
    );
    this.pose.sample(t, dt);
    const sweep = Math.sin(Math.PI * u);
    const eye = offset(v.motion, side * (1.3 + 3.1 * sweep), -3.6);
    v.eye.set(eye.x, car.position.y + 1.74, eye.z).lerp(this.startCamera, 1 - smooth(u, 0, 0.34));
    v.target
      .set(car.position.x, car.position.y + 0.87, car.position.z)
      .lerp(this.startTarget, 1 - smooth(u, 0, 0.62));
    if (this.entering) {
      const back = offset(v.motion, 0, -v.cameraDistance * Math.cos(v.pitch));
      v.eye.lerp(
        new Vector3(back.x, car.position.y + 1.14 + Math.sin(v.pitch) * v.cameraDistance, back.z),
        smooth(u, 0.67, 1),
      );
    } else {
      const back = offset(v.motion, side * 2.06 + 0.53, -0.28 - player.distance);
      v.eye.lerp(new Vector3(back.x, this.landing.y + 1.64, back.z), smooth(u, 0.64, 1));
      v.target.lerp(
        new Vector3(
          this.landing.x + 0.53 * Math.cos(v.motion.yaw),
          this.landing.y + 1.32,
          this.landing.z - 0.53 * Math.sin(v.motion.yaw),
        ),
        smooth(u, 0.65, 1),
      );
    }
    boom(c.camera, v.target, v.eye, v.world, dt, 20);
    if (u < 1) return;
    door.rotation.y = 0;
    c.keys.clear();
    c.jumpQueued = false;
    c.yaw = v.motion.yaw;
    if (this.entering) {
      c.mode = 'drive';
      car.attach(player.root);
      player.root.position.set(0, -0.24, -0.59);
      player.root.rotation.set(0, Math.PI, 0);
      v.clock.remainder = 0;
      Object.assign(v.previous, v.motion);
    } else {
      this.pose.restore();
      c.mode = 'player';
      c.pitch = -0.105;
      player.warp(this.landing.x, this.landing.z, c);
    }
    v.transition = null;
    c.changed();
  }
}
