import { TRACK, WHEELBASE } from '../vehicles/physics.js';
import { Mesh, MeshBasicMaterial, CanvasTexture, PlaneGeometry } from 'three';

// A soft contact patch keeps the tyres and feet readable at the coarser
// shadow-map resolutions. Share the profile for both actors.
export class ContactShadows {
  constructor(scene) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 64;
    const ctx = tile.getContext('2d'),
      pixels = ctx.createImageData(64, 64);
    for (let i = 0; i < 4096; i++) {
      const x = ((i % 64) - 31.5) / 32,
        z = (Math.floor(i / 64) - 31.5) / 32;
      const d = Math.min(1, x ** 4 + z ** 4);
      pixels.data[4 * i + 3] = 255 * (1 - d) ** 3;
    }
    ctx.putImageData(pixels, 0, 0);
    this.texture = new CanvasTexture(tile);
    this.plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const add = (w, d, opacity) => {
      const mesh = new Mesh(
        this.plane,
        new MeshBasicMaterial({
          map: this.texture,
          opacity,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        }),
      );
      mesh.scale.set(w, 1, d);
      scene.add(mesh);
      return mesh;
    };
    this.car = add(3.18, 5.76, 0.78);
    this.foot = add(1.08, 0.78, 0.56);
  }
  update(c) {
    const v = c.vehicle,
      p = c.player,
      car = this.car,
      foot = this.foot;
    car.visible = v.model.root.visible;
    if (car.visible) {
      const s = v.motion,
        b = v.model.root;
      car.position.copy(b.position);
      car.position.y = (s.fl + s.fr + s.rl + s.rr) / 4 + 0.023;
      car.rotation.set(
        Math.atan2(s.fl + s.fr - s.rl - s.rr, 2 * WHEELBASE),
        b.rotation.y,
        Math.atan2(s.fr + s.rr - s.fl - s.rl, 2 * TRACK),
        'YXZ',
      );
    }
    foot.visible = c.mode === 'player' && !v.transition;
    if (!foot.visible) return;
    const { x, y, z } = p.root.position;
    const h = (a, b) => p.world.height(x + a, z + b);
    const floor = h(0, 0);
    foot.position.set(x, floor + 0.021, z);
    foot.rotation.set(
      Math.atan2(h(0, -0.3) - h(0, 0.3), 0.6),
      0,
      Math.atan2(h(0.3, 0) - h(-0.3, 0), 0.6),
    );
    foot.material.opacity = 0.56 / (1 + Math.max(0, y - floor) * 3);
  }
  dispose() {
    for (const m of [this.car, this.foot]) {
      m.removeFromParent();
      m.material.dispose();
    }
    this.texture.dispose();
    this.plane.dispose();
  }
}
