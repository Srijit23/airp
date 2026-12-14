import { CarModel } from './model.js';
import { stations } from '../data/world.js';

export class VehicleController {
  constructor(engine) {
    this.engine = engine;
    this.world = engine.player.world;
    this.world.vehicle = this;
    const start = stations.find((s) => s.id === 'meridian');
    const yaw = -0.298;
    this.motion = {
      x: start.x + 2.1 * Math.cos(yaw) - 3.9 * Math.sin(yaw),
      z: start.z - 2.1 * Math.sin(yaw) - 3.9 * Math.cos(yaw),
      yaw,
    };
  }
  async load() {
    this.model = new CarModel(this.engine, await this.engine.assets.acquire('car-concept'));
    this.place();
  }
  place() {
    const { x, z, yaw } = this.motion;
    this.model.root.position.set(x, this.world.height(x, z), z);
    this.model.root.rotation.y = yaw;
  }
  occupies(x, z, r) {
    const p = this.motion,
      c = Math.cos(p.yaw),
      s = Math.sin(p.yaw);
    const a = (x - p.x) * c - (z - p.z) * s;
    const b = -(x - p.x) * s - (z - p.z) * c;
    return Math.abs(a) < 1.13 + r && b < 2.33 + r && b > -2.03 - r;
  }
  dispose() {
    this.model?.dispose();
  }
}
