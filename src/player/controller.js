import { Group, Vector3 } from 'three';
import { PlayerAnimation } from './animation.js';
import { CharacterWorld } from './collision.js';
import { motionState, advanceMotion } from './physics.js';
import { FixedClock, lerp, turn } from '../gameplay/clock.js';
import { boom } from './boom.js';

export class CharacterController {
  constructor(engine) {
    this.engine = engine;
    this.root = new Group();
    this.root.name = 'Maya';
    this.clock = new FixedClock();
    this.distance = 3.0;
    this.heading = 0;
    this.landing = 0;
    this.physicsMs = 0;
    this.animationMs = 0;
    this.world = new CharacterWorld(engine.controls, engine.forest, engine.places, engine.streamer);
    this.focus = new Vector3();
    this.eye = new Vector3();
    engine.scene.add(this.root);
  }
  async load() {
    this.handle = await this.engine.assets.acquire('player-maya');
    this.model = this.handle.value.instantiate();
    this.model.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = n.receiveShadow = true;
        n.frustumCulled = false;
      }
    });
    this.root.add(this.model);
    this.animation = new PlayerAnimation(this.model, this.handle.value.animations);
  }
  warp(x, z, c) {
    const w = this.world,
      floor = (a, b) => w.support(a, b);
    const safe = (a, b) => !w.blocked(a, b, floor(a, b)) && !w.steepAt(a, b);
    if (!safe(x, z)) {
      let found = false;
      for (const r of [1, 2, 4, 8, 16, 32, 64]) {
        for (let i = 0; i < 32; i++) {
          const nx = x + r * Math.sin((i * Math.PI) / 16),
            nz = z + r * Math.cos((i * Math.PI) / 16);
          if (safe(nx, nz)) {
            x = nx;
            z = nz;
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) return false;
    }
    this.motion = motionState(x, floor(x, z), z);
    this.previous = { ...this.motion };
    this.clock.remainder = 0;
    this.heading = c.yaw + Math.PI;
    this.root.rotation.set(0, this.heading, 0);
    this.root.position.set(x, this.motion.y, z);
    this.currentSpeed = 0;
    this.landing = 0;
    this.animation.play('Idle_Standing');
    this.camera(c, 0);
    return true;
  }
  camera(c, dt) {
    const p = this.root.position,
      yaw = c.yaw,
      pitch = Math.max(-0.85, Math.min(0.45, c.pitch));
    const y = p.y + 1.32;
    const factor = dt ? 1 - Math.exp(-(this.motion.grounded ? 16 : 5) * dt) : 1;
    this.focus.set(
      p.x + 0.53 * Math.cos(yaw),
      lerp(this.focus.y, y, factor),
      p.z - 0.53 * Math.sin(yaw),
    );
    this.eye.set(
      this.focus.x + Math.sin(yaw) * this.distance * Math.cos(pitch),
      this.focus.y - Math.sin(pitch) * this.distance,
      this.focus.z + Math.cos(yaw) * this.distance * Math.cos(pitch),
    );
    boom(c.camera, this.focus, this.eye, this.world, dt, 14);
  }
  update(dt, c) {
    const k = c.keys,
      s = this.motion;
    if (!s) return;
    const input = {
      forward: +k.has('KeyW') - +k.has('KeyS'),
      right: +k.has('KeyD') - +k.has('KeyA'),
      run: k.has('ShiftLeft') || k.has('ShiftRight'),
      jump: c.jumpQueued || k.has('Space'),
      yaw: c.yaw,
    };
    const start = performance.now();
    const alpha = this.clock.tick(dt, (h) => {
      Object.assign(this.previous, s);
      c.jumpQueued = false;
      const result = advanceMotion(s, input, h, this.world);
      this.landing = result.landed ? 0.15 : Math.max(0, this.landing - h);
    });
    this.physicsMs = performance.now() - start;
    this.root.position.set(
      lerp(this.previous.x, s.x, alpha),
      lerp(this.previous.y, s.y, alpha),
      lerp(this.previous.z, s.z, alpha),
    );
    this.currentSpeed = Math.hypot(s.vx, s.vz);
    const back = input.forward < 0 && !input.right;
    if (this.currentSpeed > 0.1)
      this.heading = turn(
        this.heading,
        Math.atan2(s.vx, s.vz) + (back ? Math.PI : 0),
        1 - Math.exp(-14 * dt),
      );
    this.root.rotation.set(0, this.heading, 0);
    let clip = 'Idle_Standing',
      rate = 1;
    if (!s.grounded) clip = s.vy > 3.5 ? 'Takeoff' : 'Air';
    else if (this.landing > 0) clip = 'Land';
    else if (this.currentSpeed > 0.13) {
      clip = this.currentSpeed > 2.5 ? 'Run' : 'Walk_Relaxed';
      rate = (back ? -1 : 1) * Math.max(0.32, this.currentSpeed / (clip === 'Run' ? 4.5 : 1.3));
    }
    const now = performance.now();
    this.animation.play(clip, clip === 'Takeoff' || clip === 'Land' ? 0.065 : 0.13, rate);
    this.animation.update(dt);
    this.animationMs = performance.now() - now;
    this.camera(c, dt);
  }
  dispose() {
    this.animation?.dispose();
    this.model?.traverse((n) => n.skeleton?.dispose());
    this.root.removeFromParent();
    this.handle?.release();
  }
}
