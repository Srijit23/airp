import { CarAudio } from './audio.js';
import { VehicleWorld } from './collision.js';
import { VehicleGround, suspend } from './ground.js';
import { Vector3 } from 'three';
import { CarModel } from './model.js';
import { stations, clamp, NEAR, tileAt } from '../data/world.js';
import { FixedClock, lerp, turn } from '../gameplay/clock.js';
import { boom } from './boom.js';
import { advanceVehicle, offset, vehicleState, wheelPose } from './physics.js';

const viewPitch = [0, 0.18, 0.035],
  viewDistance = [1, 1.45, 0.77];
const contacts = ['fl', 'fr', 'rl', 'rr'];
// Physics yaw and wheel travel are continuous, including through full rotations.
const channels = [
  'x',
  'y',
  'z',
  'pitch',
  'grade',
  'yaw',
  'roll',
  'steer',
  'travel',
  'frontLeft',
  'frontRight',
  'turnDistance',
  ...contacts,
];
export class VehicleController {
  constructor(engine) {
    this.engine = engine;
    this.world = new VehicleWorld(engine.controls, engine.forest, engine.places, engine.streamer);
    this.ground = new VehicleGround(this.world);
    const start = stations.find((s) => s.id === 'meridian');
    const yaw = -0.298;
    const p = offset({ ...start, yaw }, 2.1, 3.9);
    this.motion = vehicleState(p.x, p.z, yaw);
    this.clock = new FixedClock();
    this.input = {};
    this.pose = {};
    this.tyre = {};
    this.step = this.step.bind(this);
    this.target = new Vector3();
    this.boomOffset = new Vector3();
    this.orbit = this.orbitTime = 0;
    this.pitch = 0.166;
    this.cameraDistance = 5.25;
    this.view = 0;
    this.cameraYaw = yaw;
  }
  async load() {
    this.model = new CarModel(this.engine, await this.engine.assets.acquire('car-concept'));
    this.audio = new CarAudio();
    this.place();
  }
  place() {
    const s = this.motion;
    suspend(s, this.ground.surface(s.x, s.z, s.yaw), 0);
    this.ground.contact = null;
    this.previous = { ...s };
    this.cameraYaw = s.yaw;
    this.orbit = this.orbitTime = 0;
    this.clock.reset();
    this.render(1);
  }
  get stopped() {
    return Math.abs(this.motion.speed) < 0.35;
  }
  recover(c) {
    if (c.mode !== 'drive') return;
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
  resume(c) {
    this.orbit = 0;
    this.cameraYaw = this.motion.yaw;
    this.camera(c, 0);
    this.engine.waitForTerrain = true;
    document.querySelector('#curtain').hidden = false;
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
    const p = this.pose;
    const instant = !dt;
    const ease = instant ? 1 : 1 - Math.exp(-8 * dt);
    if (this.orbitTime > 0) this.orbitTime -= dt;
    else if (Math.abs(this.motion.speed) > 1) this.orbit = turn(this.orbit, 0, 1 - Math.exp(-3 * dt));
    this.cameraYaw = turn(this.cameraYaw, p.yaw + this.orbit, ease);
    // Follow sustained grade, independent of spring compression and brake dive.
    const pitch = this.pitch + viewPitch[this.view] - clamp(0.58 * p.grade, -0.16, 0.16);
    const reach = this.cameraDistance * viewDistance[this.view];
    this.cameraPitch = instant ? pitch : lerp(this.cameraPitch, pitch, ease);
    this.reach = instant ? reach : lerp(this.reach, reach, ease);
    const d = Math.cos(this.cameraPitch) * this.reach;
    this.target.set(p.x, p.y + 1.14, p.z);
    this.boomOffset.set(
      Math.sin(this.cameraYaw) * d,
      Math.sin(this.cameraPitch) * this.reach,
      Math.cos(this.cameraYaw) * d,
    );
    this.extension = boom(c.camera, this.target, this.boomOffset, this.world, dt, this.extension);
    c.yaw = this.cameraYaw;
    c.pitch = -this.cameraPitch;
  }
  render(alpha) {
    const a = this.previous,
      b = this.motion;
    const pose = this.pose;
    for (const k of channels) pose[k] = lerp(a[k], b[k], alpha);
    const root = this.model.root;
    root.position.set(pose.x, pose.y, pose.z);
    root.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    const cp = Math.cos(pose.pitch),
      up = cp * Math.cos(pose.roll);
    for (let i = 0; i < this.model.wheels.length; i++) {
      const w = this.model.wheels[i];
      const p = wheelPose(
        i,
        pose.steer,
        pose.travel,
        pose.turnDistance,
        this.tyre,
        i === 0 ? pose.frontLeft : i === 1 ? pose.frontRight : undefined,
      );
      const wheel = w.steering.position;
      const ground = pose[contacts[i]];
      // Solve local Y from the same YXZ basis used by the chassis.
      const offsetY = wheel.x * cp * Math.sin(pose.roll) - wheel.z * Math.sin(pose.pitch);
      wheel.y = w.restY + clamp((ground - pose.y - offsetY + w.restY * (1 - up)) / up, -0.16, 0.16);
      w.steering.rotation.y = p.heading;
      w.rolling.rotation.x = p.roll;
    }
  }
  step(h) {
    Object.assign(this.previous, this.motion);
    const s = this.motion;
    this.ground.contact = null;
    advanceVehicle(s, this.input, h, this.ground);
    if (s.impact) this.audio?.impact(Math.abs(this.previous.speed));
    const surface = this.ground.contact || this.ground.surface(s.x, s.z, s.yaw, this.ground.scratch);
    suspend(s, surface, h);
    if (
      !s.impact &&
      Math.abs(s.roll) < 0.15 &&
      Math.abs(s.pitch) < 0.18 &&
      (!this.safePose || Math.hypot(s.x - this.safePose.x, s.z - this.safePose.z) > 12)
    ) {
      this.safePose = { x: s.x, z: s.z, yaw: s.yaw };
    }
  }
  // One full catch-up at the limiter plus the bumper fits within 10 m.
  // The resident window normally covers this by hundreds of metres. A slow
  // worker or network response must never turn asphalt into bare terrain.
  ready() {
    const { roads, streamer, forest } = this.engine;
    const { x, z } = this.motion;
    for (let tz = tileAt(z - 10); tz <= tileAt(z + 10); tz++) {
      for (let tx = tileAt(x - 10); tx <= tileAt(x + 10); tx++) {
        const id = tx + ',' + tz;
        if (streamer.tiles.get(id)?.n !== NEAR || (forest.wanted?.has(id) && !forest.tiles.has(id)))
          return false;
        const entry = roads.manifest[id];
        if (
          entry &&
          ((entry.base && !roads.meshes.has(entry.base)) ||
            (entry.detail && !roads.meshes.has(entry.detail)))
        )
          return false;
      }
    }
    return true;
  }
  update(dt, c) {
    const { keys } = c;
    this.input.drive = +keys.has('KeyW') - +keys.has('KeyS');
    this.input.steer = +keys.has('KeyA') - +keys.has('KeyD');
    this.input.brake = keys.has('Space');
    const start = performance.now();
    const alpha = this.clock.tick(dt, this.step);

    this.physicsMs = performance.now() - start;
    this.render(alpha);
    this.camera(c, dt);
  }
  dispose() {
    this.audio?.dispose();
    this.model?.dispose();
  }
}
