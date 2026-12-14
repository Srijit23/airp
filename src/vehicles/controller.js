import { DoorTransfer, entrySide } from './transfer.js';
import { VehicleGround, suspend } from './ground.js';
import { Vector3 } from 'three';
import { CarModel } from './model.js';
import { stations, clamp } from '../data/world.js';
import { FixedClock, lerp, turn } from '../gameplay/clock.js';
import { boom } from '../player/boom.js';
import { advanceVehicle, offset, vehicleState, wheelPose, HALF_WIDTH, NOSE, TAIL } from './physics.js';

export class VehicleController {
  constructor(engine) {
    this.engine = engine;
    this.world = engine.player.world;
    this.world.vehicle = this;
    this.ground = new VehicleGround(this.world);
    const start = stations.find((s) => s.id === 'meridian');
    const yaw = -0.298;
    const p = offset({ ...start, yaw }, 2.1, 3.9);
    this.motion = vehicleState(p.x, p.z, yaw);
    this.clock = new FixedClock();
    this.target = new Vector3();
    this.eye = new Vector3();
    this.orbit = 0;
    this.pitch = 0.166;
    this.cameraDistance = 5.25;
    this.view = 0;
    this.cameraYaw = yaw;
  }
  async load() {
    this.model = new CarModel(this.engine, await this.engine.assets.acquire('car-concept'));
    this.place();
  }
  place() {
    const s = this.motion;
    suspend(s, this.ground.surface(s.x, s.z, s.yaw), 0);
    this.ground.contact = null;
    this.previous = { ...s };
    this.cameraYaw = s.yaw;
    this.clock.remainder = 0;
    this.render(1);
  }
  occupies(x, z, r) {
    const p = this.motion,
      c = Math.cos(p.yaw),
      s = Math.sin(p.yaw);
    const a = (x - p.x) * c - (z - p.z) * s;
    const b = -(x - p.x) * s - (z - p.z) * c;
    return Math.abs(a) < HALF_WIDTH + r && b < NOSE + r && b > -TAIL - r;
  }
  get stopped() {
    return Math.abs(this.motion.speed) < 0.35;
  }
  get eligible() {
    return !this.transition && this.stopped && !!entrySide(this.engine.player.motion, this.motion);
  }
  recover(c) {
    if (c.mode !== 'drive' || this.transition) return;
    const s = this.motion;
    let q = this.ground.findRoad(s);
    if (!q && this.safePose && !this.ground.blocked(this.safePose.x, this.safePose.z, this.safePose.yaw))
      q = this.safePose;
    if (!q) return;
    this.motion = vehicleState(q.x, q.z, q.yaw);
    this.orbit = 0;
    this.place();
    this.camera(c, 0);
    c.keys.clear();
    c.changed();
  }
  toggle(c) {
    if (!this.stopped || this.transition || c.blocked || this.engine.waitForTerrain) return;
    const entering = c.mode === 'player';
    if (!entering && c.mode !== 'drive') return;
    const side = entering ? entrySide(c.player.motion, this.motion) : -1;
    if (!side) return;
    const landing =
      this.ground.safeExit(this.motion, side) || (!entering && this.ground.safeExit(this.motion, 1));
    if (!landing) {
      this.obstructedUntil = performance.now() + 1600;
      return;
    }
    if (!entering) this.engine.scene.attach(c.player.root);
    this.transition = new DoorTransfer(this, c, entering, landing);
    c.changed();
  }
  updateTransfer(dt, c) {
    this.transition.update(this, c, dt);
  }
  leaveForInspection(c) {
    if (!this.stopped) return false;
    this.engine.scene.attach(c.player.root);
    this.pose?.restore();
    this.motion.speed = 0;
    return true;
  }
  teleport(station, c) {
    const q = this.ground.findRoad(station) || station;
    if (this.ground.blocked(q.x, q.z, q.yaw)) return;
    this.safePose = null;
    this.motion = vehicleState(q.x, q.z, q.yaw);
    this.place();
    this.camera(c, 0);
  }
  look(dx, dy) {
    this.orbit -= dx * 0.0025;
    this.pitch = clamp(this.pitch + dy * 0.0025, 0.015, 0.88);
    this.orbitTime = 1.4;
  }
  camera(c, dt) {
    const car = this.model.root,
      p = car.position;
    this.cameraYaw = turn(this.cameraYaw, car.rotation.y, dt ? 1 - Math.exp(-6 * dt) : 1);
    if (this.orbitTime > 0) this.orbitTime -= dt;
    else if (Math.abs(this.motion.speed) > 1) this.orbit = turn(this.orbit, 0, 1 - Math.exp(-3 * dt));
    const yaw = this.cameraYaw + this.orbit;
    const pitch = this.pitch + [0, 0.18, 0.035][this.view];
    const distance = this.cameraDistance * [1, 1.45, 0.77][this.view];
    const d = Math.cos(pitch) * distance;
    this.target.set(p.x, p.y + 1.14, p.z);
    this.eye.set(
      p.x + Math.sin(yaw) * d,
      this.target.y + Math.sin(pitch) * distance,
      p.z + Math.cos(yaw) * d,
    );
    boom(c.camera, this.target, this.eye, this.world, dt, 21);
    c.yaw = yaw;
    c.pitch = -pitch;
  }
  render(alpha) {
    const a = this.previous,
      b = this.motion;
    const sample = (k) => lerp(a[k], b[k], alpha);
    const root = this.model.root;
    root.position.set(sample('x'), sample('y'), sample('z'));
    root.rotation.set(sample('pitch'), sample('yaw'), sample('roll'), 'YXZ');
    for (const [i, w] of this.model.wheels.entries()) {
      const p = wheelPose(i, sample('steer'), sample('travel'), sample('turnDistance'));
      const wheel = w.steering.position;
      const ground = sample(['fl', 'fr', 'rl', 'rr'][i]);
      const offsetY = wheel.x * Math.sin(root.rotation.z) - wheel.z * Math.sin(root.rotation.x);
      wheel.y = w.restY + clamp(ground - root.position.y - offsetY, -0.14, 0.16);
      w.steering.rotation.y = p.heading;
      w.rolling.rotation.x = p.roll;
    }
  }
  update(dt, c) {
    const keys = c.keys;
    const input = {
      drive: +keys.has('KeyW') - +keys.has('KeyS'),
      steer: +keys.has('KeyA') - +keys.has('KeyD'),
      brake: keys.has('Space'),
    };
    const start = performance.now();
    const alpha = this.clock.tick(dt, (h) => {
      Object.assign(this.previous, this.motion);
      const s = this.motion;
      this.ground.contact = null;
      advanceVehicle(s, input, h, this.ground);
      const surface = this.ground.contact || this.ground.surface(s.x, s.z, s.yaw);
      suspend(s, surface, h);
      if (
        !s.impact &&
        Math.abs(s.roll) < 0.15 &&
        Math.abs(s.pitch) < 0.18 &&
        (!this.safePose || Math.hypot(s.x - this.safePose.x, s.z - this.safePose.z) > 12)
      ) {
        this.safePose = { x: s.x, z: s.z, yaw: s.yaw };
      }
    });
    this.physicsMs = performance.now() - start;
    this.render(alpha);
    this.camera(c, dt);
  }
  dispose() {
    this.model?.dispose();
  }
}
