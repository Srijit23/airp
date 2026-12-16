import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { encode } from '../scripts/city-assets.js';
import { compileCity } from '../src/roads/build.js';
import { grade, roads, offset } from '../src/roads/network.js';
import { RoadLayer, decodeCity } from '../src/roads/layer.js';
import { walkIndex, postIndex } from '../src/roads/walk-surface.js';
import { groundHeight } from '../src/world/queries.js';
import { VehicleWorld } from '../src/vehicles/collision.js';
import { VehicleGround, suspend } from '../src/vehicles/ground.js';
import { vehicleState, advanceVehicle } from '../src/vehicles/physics.js';

// Exercise the real clipped, quantized pavement, junctions and posts. No
// renderer or remote assets required. Browser checks cover streaming and trees.
const batches = compileCity();
function roadSurface(path) {
  const layer = Object.create(RoadLayer.prototype);
  layer.manifest = {};
  layer.meshes = new Map();
  for (const { x, z } of path) {
    const tx = Math.floor(x / 256),
      tz = Math.floor(z / 256),
      id = tx + ',' + tz;
    if (layer.manifest[id]) continue;
    const entry = (layer.manifest[id] = {});
    for (const kind of ['base', 'detail']) {
      const values = batches.get(id)[kind];
      if (!values.length) continue;
      const data = gunzipSync(encode(values));
      const g = decodeCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      entry[kind] = id + kind;
      layer.meshes.set(entry[kind], {
        userData: {
          walk: walkIndex(g, tx * 256, tz * 256, grade),
          posts: postIndex(g, tx * 256, tz * 256),
        },
      });
    }
  }
  const controls = {
    height: (x, z) => layer.surfaceHeight(x, z, groundHeight(x, z)),
    postAt: layer.postAt.bind(layer),
  };
  return new VehicleGround(
    new VehicleWorld(controls, { tiles: new Map() }, { lots: [], cells: new Map() }, {}),
  );
}
for (const [name, from, to, minimum] of [
  ['Basin Boulevard', 'K12', 'K72', 680],
  ['South Pass Highway', 'passS', 'uplandPass', 1200],
]) {
  test('continuous keyed driving across junctions and tile seams on ' + name, () => {
    const segments = roads.filter((r) => r.name === name);
    const points = segments
      .slice(
        segments.findIndex((r) => r.a === from),
        segments.findIndex((r) => r.b === to) + 1,
      )
      .flatMap((r) => r.samples.map((p) => offset(p, -r.section.lane * 0.5)))
      .reverse();
    const ground = roadSurface(points);
    const first = points[0];
    const s = vehicleState(first.x, first.z, Math.atan2(first.x - points[1].x, first.z - points[1].z));
    suspend(s, ground.surface(s.x, s.z, s.yaw), 0);
    let next = 0,
      maxY = 0,
      maxYaw = 0,
      maxPitch = 0,
      maxRoll = 0;
    for (let i = 0; i < 3600; i++) {
      while (
        next < points.length &&
        Math.hypot(s.x - points[next].x, s.z - points[next].z) < Math.max(10, s.speed * 0.75)
      )
        next++;
      if (next === points.length) break;
      const p = points[next];
      const angle = Math.atan2(s.x - p.x, s.z - p.z) - s.yaw;
      const error = Math.atan2(Math.sin(angle), Math.cos(angle)) - 0.16 * s.yawRate;
      const y = s.y,
        yaw = s.yaw,
        pitch = s.pitch,
        roll = s.roll;
      advanceVehicle(
        s,
        { drive: 1, steer: Math.abs(error) < 0.008 ? 0 : Math.sign(error) },
        1 / 60,
        ground,
      );
      assert.ok(!s.impact, 'unexpected impact after ' + s.travel + ' m');
      suspend(s, ground.contact, 1 / 60);
      maxY = Math.max(maxY, Math.abs(s.y - y));
      maxPitch = Math.max(maxPitch, Math.abs(s.pitch - pitch));
      maxRoll = Math.max(maxRoll, Math.abs(s.roll - roll));
      maxYaw = Math.max(maxYaw, Math.abs(s.yaw - yaw));
      assert.ok(Math.abs(s.y - ground.contact.y) < 0.1);
    }
    console.log(name, { metres: s.travel, maxY, maxPitch, maxYaw, maxRoll });
    assert.equal(next, points.length);
    assert.ok(s.travel > minimum && maxY < 0.06 && maxPitch < 0.01 && maxRoll < 0.01 && maxYaw < 0.015);
  });
}
