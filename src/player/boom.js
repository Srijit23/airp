import { Vector3 } from 'three';
import { buildingAt } from '../places/records.js';

const delta = new Vector3(),
  point = new Vector3();

// Sweep the *smoothed* camera path. Checking only the desired endpoint lets
// the old eye cut through a corner when the player changes direction.
export function boom(camera, target, desired, world, dt, stiffness) {
  const eye = camera.position;
  eye.lerp(desired, dt ? 1 - Math.exp(-stiffness * dt) : 1);
  delta.subVectors(eye, target);
  const samples = Math.max(1, Math.ceil(delta.length() / 0.19));
  for (let i = 1; i <= samples; i++) {
    point.copy(target).addScaledVector(delta, i / samples);
    const { x, y, z } = point;
    const b = buildingAt(x, z, 0.22);
    if (
      y < world.height(x, z) + 0.22 ||
      (b && y < b.position.y + b.height + 0.2 && y > b.position.y - 0.3) ||
      world.solidProp(x, z, y - 0.18, 0.36, 0.18) ||
      world.forestTrunk(x, z, y - 0.18)
    ) {
      eye.copy(target).addScaledVector(delta, Math.max(0.02, (i - 1) / samples));
      break;
    }
  }
  camera.lookAt(target);
}
