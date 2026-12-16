// Comparable moving views. Use AIRP_BENCH_ROOT to run against another checkout.
// Software mode samples every 0.4 s of simulation. Exclude the skipped physics
// steps from render timings. readPixels fences the real WebGL frame.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = process.env.AIRP_BENCH_ROOT || process.cwd();
const server = await createServer({
  root,
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'error',
});
await server.listen();
const out = process.env.TRACE_DIR || 'test-results/drive';
await mkdir(out, { recursive: true });
let browser;
try {
  const soft = !!process.env.AIRP_SOFTWARE_GL;
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: soft
      ? [
          '--no-zygote',
          '--single-process',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--disable-dev-shm-usage',
        ]
      : [],
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.setDefaultTimeout(180000);
  const errors = [];
  if (process.env.VIDEO)
    await page.exposeFunction('saveFrame', (place, i, url) =>
      writeFile(
        out + '/' + place + '-' + String(i).padStart(3, '0') + '.jpg',
        Buffer.from(url.split(',')[1], 'base64'),
      ),
    );
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.error(m.text());
      errors.push(m.text());
    }
  });
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/');
  const ready = () =>
    page.waitForFunction(
      () =>
        window.airp &&
        !airp.waitForTerrain &&
        airp.streamer.settled &&
        airp.roads.settled &&
        airp.forest.settled,
    );
  await page.waitForFunction(() => window.airp && !airp.waitForTerrain);
  await page.evaluate(() => {
    const e = airp,
      c = e.controls;
    e.renderer.setAnimationLoop(null);
    e.maxDpr = e.nextDpr = 0.8;
    e.resPeriod = -1e8;
    if (c.mode !== 'drive') throw Error('No active car');
  });
  const traces = {};
  for (const [place, station] of Object.entries({
    city: { x: -151.2, z: 45.3, yaw: -0.298 },
    pass: { x: -595, z: 1952, yaw: -0.34 },
  })) {
    if (process.env.ROUTE && process.env.ROUTE !== place) continue;
    await page.evaluate((s) => {
      const e = airp;
      e.travel({ ...s, above: 2.05, pitch: 0 });
      e.renderer.setAnimationLoop((t) => e.frame(t));
    }, station);
    await ready();
    const samples = await page.evaluate(
      async ({ place, video }) => {
        const e = airp,
          r = e.renderer,
          c = e.controls,
          v = e.vehicle,
          g = v.ground,
          gl = r.getContext();
        r.setAnimationLoop(null);
        const frames = [],
          pixel = new Uint8Array(4),
          undo = [];
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = ext
          ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER);
        let measured = {};
        const time = (obj, method, key) => {
          const fn = obj[method];
          obj[method] = function (...args) {
            const t = performance.now();
            const result = fn.apply(this, args);
            measured[key] = (measured[key] || 0) + performance.now() - t;
            return result;
          };
          undo.push(() => (obj[method] = fn));
        };
        for (const o of [e.streamer, e.forest, e.places, e.roads]) time(o, 'update', 'stream');
        time(v, 'camera', 'camera');
        time(g, 'blocked', 'collision');
        time(v, 'render', 'pose');
        time(r, 'render', 'submit');
        const tick = 1000 / 60;
        const current = () => v.model.root.position;
        const gap = () => current().distanceTo(e.camera.position);
        const start = v.motion.travel;
        let previous = gap(),
          maxGapStep = 0,
          impactCount = 0,
          maxRise = 0,
          lastY = current().y;
        // Record at 20 fps in simulation time. The pass clip starts at speed
        // to include the change of terrain tile at z=1792.
        const stride = video ? 3 : 24,
          count = video ? 100 : 25;
        let waits = 0;
        if (video && place === 'pass') {
          c.keys.add('KeyW');
          for (let k = 0; k < 303; k++) {
            if (k % 30 === 29) {
              e.frame(e.last + tick);
              await new Promise((resolve) => setTimeout(resolve, 0));
            } else c.update(1 / 60);
          }
          previous = gap();
          lastY = current().y;
        }
        for (let i = -3; i < count; i++) {
          if (i === 0) c.keys.add('KeyW');
          if (video && place === 'city') {
            if (i === 46) c.keys.add('KeyA');
            if (i === 49) {
              c.keys.delete('KeyA');
              c.keys.add('KeyD');
            }
            if (i === 55) {
              c.keys.delete('KeyD');
              c.keys.add('KeyA');
            }
            if (i === 58) c.keys.delete('KeyA');
            if (i === 64) c.keys.delete('KeyW');
            if (i === 70) c.keys.add('KeyS');
          }
          if (!v.ready()) waits++;
          let physics = 0;
          measured = {};
          for (let k = 0; k < (i < 0 ? 1 : stride); k++) {
            if (k === stride - 1 || i < 0) break;
            c.update(1 / 60);
            physics += v.physicsMs;
            if (v.motion.impact) impactCount++;
            const d = gap();
            maxGapStep = Math.max(maxGapStep, Math.abs(d - previous));
            previous = d;
            maxRise = Math.max(maxRise, Math.abs(current().y - lastY));
            lastY = current().y;
          }
          const center = e.streamer.center,
            loads = e.streamer.loads,
            t = performance.now();
          e.frame(e.last + tick);
          physics += v.physicsMs;
          const cpu = performance.now() - t;
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const frame = performance.now() - t;
          if (v.motion.impact) impactCount++;
          maxGapStep = Math.max(maxGapStep, Math.abs(gap() - previous));
          previous = gap();
          maxRise = Math.max(maxRise, Math.abs(current().y - lastY));
          lastY = current().y;
          const s = v.motion;
          if (i >= 0)
            frames.push({
              frame,
              cpu,
              physics: physics / stride,
              collision: (measured.collision || 0) / stride,
              camera: measured.camera / stride,
              pose: measured.pose / stride,
              stream: measured.stream,
              submit: measured.submit,
              calls: r.info.render.calls,
              triangles: r.info.render.triangles,
              trees: e.forest.stats.instances,
              geometries: r.info.memory.geometries,
              textures: r.info.memory.textures,
              programs: r.info.programs.length,
              loads: e.streamer.loads - loads,
              boundary: center !== e.streamer.center,
              x: s.x,
              z: s.z,
              y: s.y,
              speed: s.speed,
              gap: gap(),
              roll: s.roll,
              pitch: s.pitch,
              travel: s.travel - start,
              wheel: v.model.wheels[0].rolling.rotation.x,
            });
          if (video && i >= 0) await window.saveFrame(place, i, e.canvas.toDataURL('image/jpeg', 0.9));
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        c.keys.clear();
        undo.forEach((f) => f());
        return {
          renderer,
          waits,
          width: gl.drawingBufferWidth,
          height: gl.drawingBufferHeight,
          impactCount,
          maxGapStep,
          maxRise,
          frames,
        };
      },
      { place, video: !!process.env.VIDEO },
    );
    assert.equal(samples.impactCount, 0);
    assert.equal(samples.waits, 0);
    assert.ok(samples.frames.at(-1).travel > (place === 'pass' ? 190 : process.env.VIDEO ? 40 : 200));
    if (process.env.VIDEO) {
      // Both clips stay in forward gear. Check cadence against the integrated
      // speed, so a skipped or duplicated movement shows up even on a slow GPU.
      assert.equal(samples.frames.length, 100);
      assert.ok(samples.maxGapStep < 0.01 && samples.maxRise < 0.04);
      for (let i = 1; i < samples.frames.length; i++) {
        const a = samples.frames[i - 1],
          b = samples.frames[i];
        const metres = Math.hypot(b.x - a.x, b.z - a.z);
        const expected = (a.speed + b.speed) / 2 / 20;
        assert.ok(metres > 0 && Math.abs(metres - expected) < 0.01, place + ' discontinuity at ' + i);
        assert.ok(b.wheel < a.wheel, place + ' wheel discontinuity at ' + i);
      }
      if (place === 'pass') assert.ok(samples.frames.some((frame) => frame.boundary));
    }
    traces[place] = samples;
    console.log(place, samples.impactCount, samples.frames.at(-1), samples.maxGapStep, samples.maxRise);
    await writeFile(out + '/samples.json', JSON.stringify(traces, null, 2));
  }
  assert.ok(Object.keys(traces).length, 'Unknown driving route');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
