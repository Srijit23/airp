import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PlayerAnimation } from '../src/player/animation.js';
import { VehicleGround } from '../src/vehicles/ground.js';
import { nearby } from '../src/roads/network.js';

function resource(path) {
  const data = readFileSync(new URL('../public/assets/' + path, import.meta.url));
  assert.equal(data.readUInt32LE(8), data.length);
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + length));
  assert.ok(json.extensionsUsed.includes('EXT_meshopt_compression'));
  assert.ok(
    json.images.every((image) => image.mimeType === 'image/webp' && image.bufferView !== undefined),
  );
  return { data, json, length };
}

test('imported coupe keeps four independent wheels, calipers and both door hierarchies', () => {
  const { json } = resource('vehicles/concept.glb');
  for (const side of ['L', 'R']) {
    assert.ok(json.nodes.find((n) => n.name === 'BodyDoor' + side + 'Color1')?.children.length);
    for (const axle of ['Front', 'Rear']) {
      const name = 'Wheel' + axle + side;
      const wheel = json.nodes.find((n) => n.name === name);
      assert.ok(wheel.children.length && json.nodes.some((n) => n.name === name + 'BrakePad'));
    }
  }
});

test('actual Maya skeleton retains full-body jump clips, foot targets and the seated performance', async () => {
  const { data, json, length } = resource('player/maya.glb');
  // Node can decode the actual rig without a DOM. Leave texture decoding
  // to the production Chromium test and retain all source geometry and tracks.
  json.images = [];
  json.textures = [];
  json.materials = json.materials.map(() => ({}));
  const chunk = Buffer.from(JSON.stringify(json));
  const padded = (chunk.length + 3) & ~3;
  const copy = Buffer.concat([
    data.subarray(0, 20),
    chunk,
    Buffer.alloc(padded - chunk.length, 32),
    data.subarray(20 + length),
  ]);
  copy.writeUInt32LE(padded, 12);
  copy.writeUInt32LE(copy.length, 8);
  const { scene, animations } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.length), '');
  const player = new PlayerAnimation(scene, animations);
  const bounds = () => {
    scene.updateMatrixWorld(true);
    scene.traverse((n) => n.skeleton?.update());
    return new Box3().setFromObject(scene, true);
  };
  assert.ok(Math.abs(bounds().getSize(new Vector3()).y - 1.7) < 0.005);
  for (const clip of ['Takeoff', 'Air', 'Land']) {
    player.play(clip, 0.05);
    player.update(0.1);
    assert.ok(player.current.getClip().tracks.length > 100);
    assert.ok(bounds().min.y > -0.07);
    for (const { calf, foot, rest } of player.legs)
      assert.ok(
        calf.localToWorld(rest.clone()).distanceTo(foot.getWorldPosition(new Vector3())) < 0.001,
      );
  }
  player.seat(1, 0.2);
  assert.ok(bounds().max.y < 1.5);
  player.play('Walk_Relaxed');
  player.update(0.25);
  assert.equal(player.name, 'Walk_Relaxed');
  player.dispose();
});

test('recovery targets the open lane on South Pass and rejects occupied placements', () => {
  const p = { x: -595, z: 1952, yaw: -0.34 };
  const g = new VehicleGround({ height: () => 1, blocked: () => false });
  const q = g.findRoad(p);
  assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 6);
  assert.ok(
    nearby(q.x, q.z).some(
      (b) => b.road.kind === 'highway' && b.pts.some((t) => Math.hypot(q.x - t.x, q.z - t.z) < 2),
    ),
  );
  g.world.blocked = (x, z) => Math.hypot(x - q.x, z - q.z) < 0.05;
  assert.ok(g.blocked(q.x, q.z, q.yaw));
  g.world.blocked = () => true;
  assert.equal(g.findRoad(p), undefined);
});
