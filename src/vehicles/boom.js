import { Vector3 } from 'three';
import { buildingAt } from '../places/records.js';

const point = new Vector3();
function obstructed(world, target, offset, fraction) {
  point.copy(target).addScaledVector(offset, fraction);
  const { x, y, z } = point;
  const b = buildingAt(x, z, 0.22);
  return (
    y < world.height(x, z) + 0.22 ||
    (b && y < b.position.y + b.height + 0.2 && y > b.position.y - 0.3) ||
    world.solidProp(x, z, y - 0.18, 0.36, 0.18) ||
    world.forestTrunk(x, z, y - 0.18) ||
    world.plantedTree(x, z, y - 0.18) ||
    world.controls.postAt?.(x, z, y - 0.18, 0.18)
  );
}

// Sweep from the interpolated anchor every frame. Follow translation exactly,
// shorten immediately on contact and damp only the return to full extension.
export function boom(camera, target, offset, world, dt, extension = 1) {
  world.recenter(target.x, target.z);
  let end = dt ? 1 - (1 - extension) * Math.exp(-5 * dt) : 1;
  const samples = Math.max(1, Math.ceil((offset.length() * end) / 0.19));
  for (let i = 1; i <= samples; i++) {
    let hi = (end * i) / samples;
    if (!obstructed(world, target, offset, hi)) continue;
    let lo = (end * (i - 1)) / samples;
    for (let j = 0; j < 5; j++) {
      const mid = (lo + hi) / 2;
      if (obstructed(world, target, offset, mid)) hi = mid;
      else lo = mid;
    }
    end = Math.max(0.001, lo);
    break;
  }
  camera.position.copy(target).addScaledVector(offset, end);
  camera.lookAt(target);
  return end;
}
