// Inspect the shipping game first. Vite's development-only engine handle then
// lets us sample exact poses even when software rasterization is very slow.
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const out = 'test-results/gameplay';
await mkdir(out, { recursive: true });
const local = { host: '127.0.0.1', port: 0 };
const url = (server) => 'http://127.0.0.1:' + server.httpServer.address().port + '/';

const dev = await createServer({ server: { ...local, hmr: false, watch: null }, logLevel: 'error' });
await dev.listen();
const prod = await preview({ preview: local, logLevel: 'error' });
let browser;
try {
  const args = process.env.AIRP_SOFTWARE_GL
    ? [
        '--no-zygote',
        '--single-process',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--disable-dev-shm-usage',
      ]
    : [];
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args });
  const page = await browser.newPage({ viewport: { width: 1152, height: 648 } });
  page.setDefaultTimeout(150000);
  const errors = [],
    models = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text());
      console.error(m.text().slice(0, 500));
    }
  });
  page.on('response', (r) => {
    if (r.url().endsWith('.glb')) models.push(r.url());
    if (r.status() >= 400) errors.push(r.url());
  });
  const shot = (name) => page.screenshot({ path: out + '/' + name + '.jpg', quality: 91 });
  const ready = () => page.waitForSelector('#curtain[hidden]', { state: 'attached' });
  const key = page.keyboard;
  await page.goto(url(prod));
  await ready();
  assert.equal(await page.locator('#game-mode').innerText(), 'Driving');
  await shot('production');
  assert.equal(models.filter((url) => url.endsWith('vehicles/concept.glb')).length, 1);
  assert.ok(!models.some((url) => url.includes('/player/')));
  await page.locator('#dashboard').waitFor();
  await key.down('w');
  await page.waitForFunction(() => Number(document.querySelector('#velocity').textContent) > 8);
  await key.up('w');
  assert.equal(await page.locator('#gear').innerText(), 'D');
  console.log('Production entry and acceleration passed', errors);
  assert.deepEqual(errors, []);
  await page.goto(url(dev));
  await page.waitForFunction(() => window.airp && !airp.waitForTerrain);
  const pause = () =>
    page.evaluate(() => {
      const e = window.airp;
      e.renderer.setAnimationLoop(null);
      e.nextDpr = 1;
      e.resPeriod = -1e7;
    });
  await pause();
  async function step(frames, keys = [], name) {
    for (const k of keys) await key.down(k);
    const result = await page.evaluate((n) => {
      const e = window.airp,
        c = e.controls,
        v = e.vehicle;
      let cpu = 0,
        hits = 0,
        maxStep = 0,
        waits = 0;
      for (let i = 1; i < n; i++) {
        const { x, z } = v.motion;
        if (c.mode === 'drive' && !v.ready()) waits++;
        c.update(1 / 60);
        if (v.motion.impact) hits++;
        maxStep = Math.max(maxStep, Math.hypot(v.motion.x - x, v.motion.z - z));
        cpu += v.physicsMs || 0;
      }
      e.frame(e.last + 1000 / 60);
      e.ui.atlas.drawMini();
      const actor = v.motion;
      return {
        mode: c.mode,
        hits,
        waits,
        maxStep,
        speed: actor.speed,
        height: actor.y - v.world.height(actor.x, actor.z),
        x: actor.x,
        z: actor.z,
        pitch: actor.pitch,
        impact: actor.impact,
        travel: v.motion.travel,
        turn: v.motion.steer,
        view: v.view,
        wheels: v.model.wheels.map((w) => [
          w.rolling.rotation.x,
          w.steering.rotation.y,
          w.steering.position.y,
        ]),
        forest: e.forest.stats?.instances,
        calls: e.renderer.info.render.calls,
        triangles: e.renderer.info.render.triangles,
        ms: cpu / Math.max(1, n - 1),
      };
    }, frames);
    for (const k of keys) await key.up(k);
    if (name) {
      console.log(name, JSON.stringify(result));
      await shot(name);
    }
    assert.ok(Number.isFinite(result.height));
    assert.equal(result.waits, 0);
    assert.equal(result.hits, 0);
    assert.ok(result.maxStep < 0.63);
    return result;
  }
  let r = await step(5);
  assert.ok(r.mode === 'drive' && r.speed === 0 && Math.abs(r.height) < 0.1);
  assert.ok(
    await page.evaluate(() => !('player' in airp) && !document.querySelector('#vehicle-action')),
  );
  await key.press('c');
  assert.equal((await step(8)).view, 1);
  await key.press('c');
  await key.press('c');
  r = await step(217, ['w'], 'city');
  assert.ok(r.speed > 14 && r.travel > 25 && r.wheels.every(([angle]) => angle < -40));
  assert.ok(Math.abs(r.height) < 0.12 && !r.impact && r.view === 0);
  const coast = await step(45);
  assert.ok(coast.speed < r.speed && coast.speed > r.speed - 2);
  r = await step(12, ['a', 'w']);
  assert.ok(r.wheels[0][1] > r.wheels[1][1] && r.wheels[1][1] > 0 && r.wheels[2][1] === 0);
  r = await step(19, ['d', 'w']);
  assert.ok(r.wheels[1][1] < r.wheels[0][1] && r.wheels[0][1] < 0);
  r = await step(107, ['s'], 'braking');
  assert.ok(r.speed >= 0 && r.speed < 6);
  await page.evaluate(() => airp.controls.look(-580, 42));
  r = await step(67, ['s', 'a'], 'steering');
  assert.ok(r.speed < 0 && r.wheels[0][1] > 0.4 && r.wheels[3][1] === 0);
  const reversing = await step(16, ['s', 'a']);
  assert.ok(reversing.wheels.every(([angle], i) => angle > r.wheels[i][0]));

  r = await step(54, ['Space'], 'handbrake');
  assert.ok(r.speed === 0 && (await page.isVisible('#handbrake')));
  await key.press('r');
  assert.equal((await step(4)).speed, 0);
  const travel = async (station) => {
    if (typeof station === 'string') {
      await key.press('m');
      await page.locator('#stations').getByText(station, { exact: true }).click();
    } else await page.evaluate((s) => airp.travel(s), station);
    await page.evaluate(() => airp.renderer.setAnimationLoop((t) => airp.frame(t)));
    await ready();
    await page.waitForFunction(() => !airp.waitForTerrain && !airp.controls.blocked);
    await pause();
  };
  await travel('Alder Vale');
  r = await step(149, ['w'], 'alder');
  assert.ok(Math.abs(r.z - 1576) < 80 && r.speed > 9 && !r.impact);
  await travel({ x: -595, z: 1952, above: 2.05, yaw: -0.34, pitch: 0.035 });
  r = await step(165, ['w'], 'highway');
  assert.ok(Math.abs(r.z - 1952) < 85 && r.forest > 0 && r.speed > 10 && !r.impact);
  const highway = await page.evaluate(async () => {
    const e = airp,
      { nearby } = await import('/src/roads/network.js');
    const b = e.vehicle.motion;
    const road = nearby(b.x, b.z).find(
      (q) => q.road.kind === 'highway' && q.pts.some((t) => Math.hypot(t.x - b.x, t.z - b.z) < 5),
    )?.road;
    return {
      road: road?.name,
      bank: b.roll,
      pitch: b.pitch,
      tiles: e.forest.tiles.size,
      loads: e.streamer.loads,
    };
  });
  console.log('Highway', highway);
  assert.ok(highway.tiles > 0 && highway.road === 'South Pass Highway');
  const startTile = Math.floor(r.z / 256);
  // Advance along the highway in short segments so terrain and forest get
  // actual camera updates on both sides of the tile boundary.
  for (let i = 0; i < 7; i++) {
    r = await step(60, ['w']);
    assert.ok(!r.impact && Math.abs(r.height) < 0.16);
  }
  assert.notEqual(startTile, Math.floor(r.z / 256));
  console.log('Crossed South Pass tile', r.z, r.travel, r.speed, r.forest);
  assert.ok(r.speed > 29);
  const bend = await step(8, ['a']);
  assert.ok(bend.turn > 0 && bend.turn < 0.06);
  await travel('Meridian Junction');
  r = await step(15);
  assert.ok(r.mode === 'drive' && r.speed === 0);
  const contact = await page.evaluate(async () => {
    const { buildings, localPoint } = await import('/src/places/records.js');
    const { vehicleState, advanceVehicle } = await import('/src/vehicles/physics.js');
    const g = airp.vehicle.ground;
    for (const b of buildings.filter((b) => Math.hypot(b.position.x + 151, b.position.z - 45) < 150)) {
      for (const side of [-1, 1]) {
        const p = localPoint(b.position, b.yaw, 0, side * (b.depth / 2 + 7));
        const yaw = b.yaw + (side === -1 ? Math.PI : 0);
        if (g.blocked(p.x, p.z, yaw)) continue;
        const s = vehicleState(p.x, p.z, yaw);
        for (let i = 0; i < 150 && !s.impact; i++) advanceVehicle(s, { drive: 1 }, 1 / 60, g);
        const gap =
          Math.abs((s.x - b.position.x) * Math.sin(b.yaw) + (s.z - b.position.z) * Math.cos(b.yaw)) -
          b.depth / 2;
        if (s.impact && gap > 2.2 && gap < 2.7)
          return { id: b.id, gap, travel: s.travel, speed: s.speed };
      }
    }
    return null;
  });
  console.log('Building contact', contact);
  assert.ok(contact && contact.travel > 3 && contact.speed === 0);
  for (const [k, mode] of [
    ['g', 'fly'],
    ['g', 'ground'],
    ['v', 'drive'],
  ]) {
    await key.press(k);
    await page.evaluate(() => airp.renderer.setAnimationLoop((t) => airp.frame(t)));
    await ready();
    await pause();
    assert.equal((await step(3)).mode, mode);
  }
  assert.deepEqual(errors, []);
  console.log('PASS production and instrumented gameplay');
} finally {
  await browser?.close();
  await dev.close();
  await prod.close();
}
