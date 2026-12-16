import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
