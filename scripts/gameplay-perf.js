// Run once with AIRP_BENCH_ROOT pointing at a checkout of the parent build
// and once without. Same lens, spot, streaming window, DPR and sync read.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const server = await createServer({
  root: process.env.AIRP_BENCH_ROOT || process.cwd(),
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  logLevel: 'error',
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: process.env.AIRP_SOFTWARE_GL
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
  page.on('pageerror', console.error);
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/');
  await page.waitForFunction(() => window.airp && !airp.waitForTerrain);
  await page.evaluate(() => {
    const e = airp;
    e.quality('medium');
    e.maxDpr = e.nextDpr = 0.8;
    e.resPeriod = -1e8;
    e.controls.suspend(true);
    // Retain the new actors, if present, and compare the same world pixels.
    const c = e.controls;
    c.yaw = -0.29;
    c.pitch = -0.055;
    e.camera.position.set(-152.2, c.height(-152.2, 48.6) + 1.76, 48.6);
    c.orient();
  });
  await page.waitForFunction(() => !airp.waitForTerrain && airp.streamer.settled && airp.forest.settled);
  const results = await page.evaluate(async () => {
    const e = airp,
      r = e.renderer,
      gl = r.getContext();
    r.setAnimationLoop(null);
    const times = [],
      b = new Uint8Array(4);
    for (let i = 0; i < 14; i++) {
      const start = performance.now();
      e.frame(start);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
      if (i > 2) times.push(performance.now() - start);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const median = times.slice().sort((a, b) => a - b)[5];
    return {
      mode: e.controls.mode,
      medianMs: median,
      fps: 1000 / median,
      times,
      calls: r.info.render.calls,
      triangles: r.info.render.triangles,
      ...r.info.memory,
      drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      trees: e.forest.stats.instances,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    };
  });
  console.log(JSON.stringify(results));
} finally {
  await browser?.close();
  await server.close();
}
