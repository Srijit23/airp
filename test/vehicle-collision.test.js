import test from 'node:test';
import assert from 'node:assert/strict';
import { probeHitsBox } from '../src/vehicles/collision.js';
import { postIndex } from '../src/roads/walk-surface.js';

test('vehicle probe clears rounded corners and overhead props but stops at a fence', () => {
  const box = { x: 0, z: 0, ux: 1, uz: 0, vx: 0, vz: 1, hx: 1, hz: 0.1, minY: 0, maxY: 1.2 };
  const hit = (x, y, z) => probeHitsBox(x, z, y, 1.7, 0.38, box);
  assert.equal(hit(0, 0, 0.43), true);
  assert.equal(hit(1.32, 0, 0.42), false);
  assert.equal(hit(0, 1.21, 0), false);
});
test('streetlight index excludes pavement and respects streamed tile offsets', () => {
  const pos = [2, 10, 3, 2, 17, 3, 2.08, 10, 3.1];
  const query = postIndex(
    { attributes: { position: { array: pos }, surface: { array: [4, 4, 4] } } },
    -256,
    256,
  );
  assert.ok(query(-254, 259, 10, 0.38));
  assert.ok(!query(-255, 259, 10, 0.38));
  assert.ok(!query(-254, 259, 18, 0.38));
});
