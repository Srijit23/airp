import { Group, PMREMGenerator, Vector3 } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function pivot(parent, part) {
  const group = new Group();
  parent.add(group);
  part.getWorldPosition(group.position);
  parent.worldToLocal(group.position);
  group.attach(part);
  return group;
}

export class CarModel {
  constructor(engine, handle) {
    this.handle = handle;
    this.root = new Group();
    this.root.name = 'Lagoon';
    const model = handle.value.instantiate();
    this.body = new Group();
    this.root.add(this.body);
    this.body.add(model);
    model.rotation.y = Math.PI;
    // The source origin lies 8.5 cm behind the midpoint of the two axles.
    model.position.z = 0.085;
    this.root.updateMatrixWorld(true);
    this.doors = ['L', 'R'].map((side) =>
      pivot(this.body, model.getObjectByName('BodyDoor' + side + 'Color1')),
    );
    this.wheels = ['FrontL', 'FrontR', 'RearL', 'RearR'].map((corner, i) => {
      const wheel = model.getObjectByName('Wheel' + corner);
      const caliper = wheel.getObjectByName('Wheel' + corner + 'BrakePad');
      const axle = new Vector3(1, 0, 0).transformDirection(wheel.matrixWorld);
      if (axle.x < 0) axle.negate();
      const steering = pivot(this.root, wheel);
      const rolling = new Group();
      steering.add(rolling);
      rolling.attach(wheel);
      // The GLB is posed with steering lock. Neutralize it once in chassis space.
      wheel.rotateOnWorldAxis(new Vector3(0, 1, 0), Math.atan2(axle.z, axle.x));
      steering.attach(caliper);
      return { steering, rolling, front: i < 2, restY: steering.position.y };
    });

    engine.scene.add(this.root);
  }
  preparePaint(renderer) {
    if (this.environment) return;
    // Local paint and glass reflections only. Leave the world lighting alone.
    const studio = new RoomEnvironment(),
      generator = new PMREMGenerator(renderer);
    this.environment = generator.fromScene(studio, 0.035, 0.1, 100, { size: 64 });
    studio.dispose();
    generator.dispose();
    this.root.traverse((part) => {
      if (!part.isMesh) return;
      part.castShadow = !part.material.transparent;
      part.receiveShadow = true;
      part.material.envMap = this.environment.texture;
      part.material.envMapIntensity = 0.65;
      if (part.material.transparent) {
        part.material.depthWrite = false;
        part.material.forceSinglePass = true;
      }
    });
  }
  dispose() {
    this.root.removeFromParent();
    this.environment?.dispose();
    this.handle.release();
  }
}
