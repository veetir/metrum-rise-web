// SPDX-License-Identifier: GPL-3.0-or-later
/** In a fresh browser context, ride and fly over a new game. */
export async function tour(page, seconds) {
  const ready = async () => {
    await page.waitForFunction(() => window.game?.city.whole, null, { timeout: 90000 });
    return page.evaluate(async () => {
      const { renderer } = window.game;
      await new Promise(requestAnimationFrame);
      await renderer.backend.device.queue.onSubmittedWorkDone();
      return Math.round(performance.now());
    });
  };
  console.log('first frame ms', await ready());
  await page.evaluate(() => window.game.mode('ride')); await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.scooter.speed > 5);
  await page.keyboard.up('w'); await page.evaluate(() => window.game.mode('fly'));
  const from = await page.evaluate(() => window.game.camera.position.toArray());
  await page.keyboard.down('w'); await page.waitForTimeout(500); await page.keyboard.up('w');
  const moved = await page.evaluate(([x, , z]) => { const { position: p } = window.game.camera; return Math.hypot(p.x - x, p.z - z); }, from);
  if (moved < 3) throw Error('Fly did not move');
  console.log('jet ski >5 m/s, flew', Math.round(moved), 'm');
  if (seconds) {
    const session = await page.context().newCDPSession(page);
    const browser = await page.context().browser().newBrowserCDPSession();
    if (process.env.MEMORY) {
      const { processInfo } = await browser.send('SystemInfo.getProcessInfo');
      const kind = new Map(processInfo.map(p => [p.id, p.type]));
      browser.on('Tracing.dataCollected', ({ value }) => {
        for (const e of value) {
          const totals = e.args?.dumps?.process_totals;
          if (!totals || !['renderer', 'GPU'].includes(kind.get(e.pid))) continue;
          const size = parseInt(totals.private_footprint_bytes, 16);
          if (size >= 100 * 1048576) console.log(kind.get(e.pid), 'private MiB', Math.round(size / 1048576));
        }
      });
      await browser.send('Tracing.start', { categories: '-*,disabled-by-default-memory-infra' });
    }
    const memory = async () => {
      if (process.env.COLLECT) await session.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await session.send('Runtime.getHeapUsage');
      if (process.env.MEMORY) await browser.send('Tracing.requestMemoryDump', { levelOfDetail: 'background' });
      console.log('JS heap + backing MiB', Math.round(usedSize / 1048576), Math.round(backingStorageSize / 1048576));
    };
    await memory();
    const sampler = setInterval(memory, 30000);
    try { console.log(await page.evaluate(flight, seconds)); } finally { clearInterval(sampler); }
    await memory();
    if (process.env.MEMORY) {
      const complete = new Promise(resolve => browser.once('Tracing.tracingComplete', resolve));
      await browser.send('Tracing.end'); await complete;
    }
  }
}

/** Real animation loop, an 850 m/s orbit at 350 m above the lake. Include shadow refreshes. */
async function flight(seconds) {
  const { world, fly, renderer } = window.game, radius = world.half * 0.73;
  const gaps = [], memory = [], next = () => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
  let start = await next(), last = start, sample = 0, calls = renderer.info.render.calls;
  while (last - start < (seconds + 2) * 1000) {
    const angle = (last - start) * 0.85 / radius;
    fly.view([Math.cos(angle) * radius, world.header.lake + 350, Math.sin(angle) * radius, Math.PI - angle, -0.65, 0]);
    const now = await next();
    if (calls === renderer.info.render.calls) continue;
    calls = renderer.info.render.calls;
    if (now - start > 2000) {
      gaps.push(now - last);
      if (now >= sample) {
        sample = now + 30000;
        memory.push([Math.round(performance.memory.usedJSHeapSize / 1048576), renderer.info.memory.geometries, renderer.info.memory.textures]);
      }
    }
    last = now;
  }
  gaps.sort((a, b) => a - b);
  return { frames: gaps.length, ms: gaps.reduce((a, b) => a + b) / gaps.length, p99: gaps[Math.floor(gaps.length * 0.99)], max: gaps.at(-1), heapMiB_geometries_textures: memory };
}
