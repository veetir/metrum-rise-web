// SPDX-License-Identifier: GPL-3.0-or-later
// check | look VIEW... | compare VIEW... | speed VIEW... | play
// Views: home, high, lake, shore, forest, woods, edge, bank, pond, moon, ride5 (a jet ski under way), drive-town, drive-forest, drive-fast; `VIEW@21.3` at that hour. MAP=ridge or MAP=kuopio for the other maps.
// `NAME/VIEW` is a view of the city in public/sim/NAME instead of a new one on the map; `run:VIEW` lets the clock run and says how evenly the frames come; `rate8` says how a city keeps up at 8x; six numbers (x, height, z, turn, tilt, metres back) are a view too.
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { tour } from './tour.mjs';
import { createServer } from 'vite';
import { pilot } from './pilot.mjs';
const [command, ...names] = process.argv.slice(2);
const map = process.env.MAP ?? 'lakeside';
const root = fileURLToPath(new URL('..', import.meta.url));
if (!['public/world', 'public/buildings', 'public/sounds', 'public/sim', 'made/catalogue.json'].every(d => existsSync(root + d))) { console.error('The assets are missing. Make them with: npm run assets -- GAME PACK... (see README.md)'); process.exit(1); }
// Another copy of the project sets PORT to run beside this one.
const port = Number(process.env.PORT ?? 5300);
const run = (program, args) => spawnSync(program, args, { cwd: root, stdio: 'inherit' }).status === 0;
/** The browser keeps no page: a tab that is opened again would show the one from before the last change. */
const fresh = server => { server.middlewares.use((q, r, next) => { if (/^\/(\?|$)/.test(q.url)) { const set = r.setHeader; r.setHeader = (name, value) => set.call(r, name, name.toLowerCase() === 'cache-control' ? 'no-store' : value); } next(); }); };
if (command === 'play') { const s = await createServer({ root, server: { port, strictPort: true }, plugins: [{ name: 'fresh', configureServer: fresh }] }); await s.listen(); s.printUrls(); }
else if (command === 'check') process.exit(run('npx', ['tsc']) && run('node', ['--test', '--test-reporter=dot', 'tests/*.test.ts']) ? 0 : 1);
else if (['look', 'compare', 'speed'].includes(command)) {
  const { chromium } = await import('playwright');
  mkdirSync(`${root}out`, { recursive: true });
  const server = await createServer({ root, server: { port: port + 10, hmr: false, watch: null }, logLevel: 'error' }); await server.listen();
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-precise-memory-info', '--enable-unsafe-webgpu', '--enable-gpu', process.platform === 'darwin' ? '--use-angle=metal' : '--enable-features=Vulkan', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  let bad = false;
  /** The page's frames with the simulation standing and running, and what the worker gave. */
  const watchSim = async times => {
    const { sim, clock } = window.game;
    const gaps = async ms => { const all = [], start = performance.now(); for (let last = start; last - start < ms;) { const now = await new Promise(requestAnimationFrame); if (now > last) all.push(now - last); last = Math.max(now, last); } all.sort((a, b) => a - b); return `${all.length / ms * 1000 | 0} frames a second, gap p99 ${all[all.length * 0.99 | 0].toFixed(0)} worst ${all.at(-1).toFixed(0)} ms`; };
    clock.speed = 0; await gaps(2000); const still = await gaps(4000);
    clock.speed = times; await gaps(500);
    const from = { states: sim.count, minute: sim.now.minute }, start = performance.now(), running = await gaps(4000), seconds = (performance.now() - start) / 1000, { day, minute, residents, cars, people } = sim.now;
    return `standing ${still}; running ${running}, ${((sim.count - from.states) / seconds).toFixed(1)} states and ${(((minute - from.minute + 1440) % 1440) / seconds).toFixed(2)} minutes a second; day ${day} minute ${minute.toFixed(0)}, ${residents} residents, ${cars.count} cars, ${people.count} people out`;
  };
  // Alternate identical cameras in the same browser. Keep Vite's cache in this checkout.
  if (command === 'speed' && process.env.PAIR) {
    const other = await createServer({ root: process.env.PAIR, cacheDir: root + 'out/paired-cache', server: { port: port + 11, hmr: false, watch: null }, logLevel: 'error' });
    await other.listen();
    const pages = [];
    for (const offset of [11, 10]) {
      const page = await browser.newPage({ viewport: { width: 1728, height: 1084 } });
      await page.goto(`http://localhost:${port + offset}/?map=${map}&still`);
      await page.waitForFunction(() => window.game);
      pages.push(page);
    }
    for (const name of names) {
      const camera = await pages[1].evaluate(view => window.game.views[view], name);
      for (const p of pages) await p.evaluate(async view => {
        const { fly, renderer, draw } = window.game;
        if (!view || renderer.domElement.width !== 1728) throw Error('Invalid comparison ' + view);
        fly.view(view);
        for (let i = 0; i < 4; i++) { await new Promise(requestAnimationFrame); draw(); }
        await renderer.backend.device.queue.onSubmittedWorkDone();
      }, camera);
      const times = [[], []];
      for (let i = 0; i < 5; i++) for (const [k, p] of pages.entries()) times[k].push((await p.evaluate(() => window.game.measure())).frame);
      console.log(name, ...times.map(t => t.map(x => x.toFixed(2)).join(' ') + ' median ' + t.sort((a, b) => a - b)[2].toFixed(2)));
    }
    await browser.close(); await other.close(); await server.close(); process.exit(0);
  }
  const show = async name => {
    // `home@21.3` is that view at that hour, `run:home` with the clock running, `town/home` in the city of public/sim/town.
    const [, run, town, rest] = /^(run:)?(?:(\w+)\/)?(.*)$/.exec(name), [view, hour] = rest.split('@');
    const rate = /^rate(\d*)$/.exec(view), file = (map === 'lakeside' ? name : map + '-' + name).replace(/[:/]/g, '_') + (process.env.WEATHER ? `_w${process.env.WEATHER}` : '');
    const picture = view === 'picture';
    const page = await browser.newPage({ viewport: picture ? { width: 1024, height: 1024 } : { width: 1728, height: 1084 } });
    page.on('pageerror', e => { bad = true; console.log('ERROR', e.message); });
    page.on('console', m => { if (['error', 'warning'].includes(m.type())) { bad ||= m.type() === 'error'; console.log(m.type(), m.text().slice(0, 1500)); } });
    if (view === 'tour') {
      await page.goto(`http://localhost:${port + 10}/?map=${map}`);
      await tour(page, Number(process.env.FLIGHT)); await page.close(); return;
    }
    await page.goto(`http://localhost:${port + 10}/?map=${map}${town ? `&town=${town}` : ''}${run || rate ? '' : '&still'}${hour ? `&hour=${hour}` : ''}${process.env.WEATHER ? `&weather=${process.env.WEATHER}` : ''}&${view.startsWith('ride') ? `ride=${view.slice(4) || 5}` : `view=${picture ? 'above' : rate ? 'high' : view.startsWith('drive-') ? 'home' : view}`}`);
    try { await page.waitForFunction('window.game || document.getElementById("stop").textContent', null, { timeout: 90000 }); } catch { console.log('ERROR the game did not start'); bad = true; }
    if (run || rate) try { await page.waitForFunction('window.game.sim.count > 1 && window.game.city.whole', null, { timeout: 90000 }); console.log(name.padEnd(8), await page.evaluate(watchSim, Number(rate?.[1] || 1))); } catch (e) { bad = true; console.log('ERROR the simulation did not start:', await page.evaluate('window.game.sim.failed'), e.message.split('\n')[0]); }
    if (process.env.CAMERA) await page.evaluate(async values => {
      const { camera, fly, draw } = window.game;
      fly.view(values); camera.fov = values[6]; camera.updateProjectionMatrix();
      for (let i = 0; i < 4; i++) { await new Promise(requestAnimationFrame); draw(); }
    }, process.env.CAMERA.split(',').map(Number));
    // `drive-town` and `drive-forest`: the middle and the longest frame of a drive, or a picture from it.
    const [, where] = view.match(/^drive-(\w+)$/) ?? [];
    if (where) { const r = await page.evaluate(pilot, { where, seconds: command === 'speed' ? Number(process.env.FOR ?? 20) : Number(process.env.AT ?? 6), timed: command === 'speed', kind: Number(process.env.CAR ?? 0) }); if (command === 'speed') console.log(name.padEnd(16), r); }
    if (picture) {
      await page.addStyleTag({ content: 'body > :not(canvas){display:none!important}' });
      const path = `${root}public/ui/maps/${map}.jpg`;
      await page.screenshot({ path: `${root}out/${map}.png` });
      if (!run('ffmpeg', ['-y', '-loglevel', 'error', '-i', `out/${map}.png`, '-vf', 'scale=512:512:flags=lanczos', '-q:v', '2', path])) bad = true;
      console.log(path);
    } else if (command === 'speed' && where) { /* Timed on the way. */ } else if (command === 'speed' && !rate) { const r = await page.evaluate(async () => {
      // As on a drive, present each picture. Drain the queue once per sample.
      const { renderer, draw } = window.game, { queue } = renderer.backend.device, all = [];
      for (let i = 0; i < 5; i++) {
        await queue.onSubmittedWorkDone();
        const from = performance.now(); let cpu = 0;
        for (let f = 0; f < 240; f++) {
          const start = performance.now(); draw(); cpu += performance.now() - start;
          await new Promise(requestAnimationFrame);
        }
        await queue.onSubmittedWorkDone(); all.push({ frame: (performance.now() - from) / 240, cpu: cpu / 240 });
      }
      return all;
    });
      const draws = await page.evaluate(() => { const { renderer, draw } = window.game; renderer.info.reset(); draw(); return renderer.info.render.drawCalls; });
      const f = r.map(x => x.frame).sort((a, b) => a - b); console.log(name.padEnd(8), 'ms/frame', f.map(x => x.toFixed(2)).join(' '), ' cpu', r[2].cpu.toFixed(2), 'draws', draws); }
    else { await page.waitForTimeout(300); await page.addStyleTag({ content: 'body > :not(canvas,#drive){display:none!important}' }); await page.screenshot({ path: `${root}out/${file}.png` }); console.log(`${root}out/${file}.png`); }
    await page.close();
    const reference = `${root}reference/${view}.png`;
    if (command === 'compare' && existsSync(reference)) { run('ffmpeg', ['-y', '-loglevel', 'error', '-i', reference, '-i', `out/${file}.png`, '-filter_complex', '[0]scale=1728:1084[a];[a][1]hstack', '-q:v', '3', `out/${view}_compare.jpg`]); console.log(`${root}out/${name}_compare.jpg`); }
  };
  // Pictures three at a time; times one at a time.
  const queue = names.length ? names : ['home', 'high'];
  await Promise.all(Array.from({ length: command === 'speed' ? 1 : 3 }, async () => { while (queue.length) await show(queue.shift()); }));
  await browser.close(); await server.close(); process.exit(bad ? 1 : 0);
} else { console.log('check | look VIEW | compare VIEW | speed VIEW | play'); process.exit(1); }
