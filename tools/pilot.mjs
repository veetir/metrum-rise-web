// SPDX-License-Identifier: GPL-3.0-or-later
/** Runs in the page: drives along the roads by itself, the same way every time, and times each frame. `where` is town, forest or fast. */
export async function pilot({ where, seconds, timed, kind }) {
  const { game } = window, { drive, live, draw, sim, clock, renderer, camera, mode, world, over, city: town } = game, city = drive.city, { queue } = renderer.backend.device, home = world.header.home;
  // A live snapshot restores the save's clock. Keep the requested lighting hour as the city runs.
  const hour = new URLSearchParams(location.search).get('hour');
  let shift = 0;
  // The page's own loop would draw frames of its own between these.
  if (timed) { renderer.setAnimationLoop(null); clock.speed = 1; live(); if (hour !== null) shift = Number(hour) - clock.hour; }
  // The start: near the middle of the town, or where most trees stand by the road.
  let best = -1, from = [home[0], home[2]], yaw = 0;
  for (const { mesh: { vertices: v }, road } of town.floors.values()) if (road) for (let k = 0; k < v.length; k += 14 * 7) {
    // Asphalt or gravel that a car goes on.
    if (v[k + 10] !== 0 && v[k + 10] !== 3 || v[k + 9] < 1.7) continue;
    const x = v[k], z = v[k + 2], near = Math.hypot(x - home[0], z - home[2]); let trees = 0; if (where === 'forest') for (const [a, b] of [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40], [80, 0], [-80, 0], [0, 80], [0, -80]]) trees += city.trees(x + a, z + b);
    const score = where === 'town' ? 5000 - near : where === 'fast' ? v[k + 7] : trees; if (score > best) { best = score; from = [x, z]; }
  }
  for (let i = 0; i < 40; i++) { city.ready(...from); await new Promise(r => setTimeout(r, 5)); }
  const r = city.road(...from, 40); if (r) yaw = Math.atan2(r.dx, r.dz);
  mode('drive_on'); drive.menu.set(kind, 0); if (!drive.start(from[0], from[1], yaw)) throw new Error('No road to drive on');
  for (let i = 0; i < 40; i++) { city.ready(from[0], from[1]); await new Promise(r => setTimeout(r, 5)); }
  await queue.onSubmittedWorkDone(); const began = performance.now(), tens = []; let ten = began;
  // What of a slow frame each part of the drawing took.
  const spent = {}, slowest = []; for (const [name, of, method] of [['shadows', game.shadows, 'step'], ['trees', game.trees, 'follow'], ['low', game.low, 'follow'], ['cover', game.cover, 'follow'], ['rock', game.rock, 'follow'], ['buildings', game.buildings, 'follow'], ['render', renderer, 'render']]) {
    const was = of[method]; of[method] = function (...a) { const t = performance.now(), r = was.apply(this, a); spent[name] = (spent[name] ?? 0) + performance.now() - t; return r; }; }
  const { car } = drive, times = [], cpu = [], parts = { live: [], car: [], look: [], ready: [], draw: [], rest: [] }, dt = 1 / 60, top = where === 'town' ? 14 : where === 'fast' ? 50 : 25; let fastest = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const far = 6 + car.speed * 0.7, ax = car.x - Math.sin(car.travel) * far, az = car.z - Math.cos(car.travel) * far, r = city.road(ax, az, 40); let turn = 0, off = 0;
    if (r) { let { dx, dz } = r; if (dx * -Math.sin(car.heading) + dz * -Math.cos(car.heading) < 0) { dx = -dx; dz = -dz; } const by = Math.min(r.wide / 4, 1.75), tx = r.x - dz * by - car.x, tz = r.z + dx * by - car.z; off = Math.atan2(-tx, -tz) - car.heading; off = Math.atan2(Math.sin(off), Math.cos(off)); turn = Math.max(-1, Math.min(1, off * 3)); }
    const want = top * Math.max(0.35, 1 - Math.abs(off) * 2.5), t0 = performance.now();
    let t = t0; const part = name => { const n = performance.now(); parts[name].push(n - t); t = n; };
    if (timed) { live(); clock.hour += shift; } part('live'); drive.go(dt, Math.max(-1, Math.min(1, (want - car.speed) * 0.5)), turn, false, false); part('car'); drive.look(dt, camera); part('look'); city.ready(car.x - Math.sin(car.travel) * car.speed * 0.7, car.z - Math.cos(car.travel) * car.speed * 0.7); part('ready');
    if (timed || i > seconds * 60 - 30) { draw(dt); part('draw'); cpu.push(performance.now() - t0); if (cpu.at(-1) > 8) slowest.push(`${i}: ${Object.entries(spent).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' ')}`); for (const k in spent) spent[k] = 0; await new Promise(requestAnimationFrame); times.push(performance.now() - t0); part('rest'); if (i % 60 === 59) { await queue.onSubmittedWorkDone(); const n = performance.now(); tens.push((n - ten) / 60); ten = n; } }
    fastest = Math.max(fastest, car.speed);
  }
  await queue.onSubmittedWorkDone(); const all = (performance.now() - began) / times.length;
  const sort = l => [...l].sort((a, b) => a - b), of = l => { const o = sort(l); return `${o[o.length >> 1]?.toFixed(2)}/${o[o.length - 1]?.toFixed(1)}`; }, split = Object.entries(parts).map(([k, l]) => `${k} ${of(l)}`).join(', ');
  const still = timed ? await game.measure(120) : { frame: 0 }; drive.view.group.visible = false; const without = timed ? await game.measure(120) : still;
  // Sixty frames are timed together: each wait for the graphics card idles for up to a sixtieth of a second, and a wait every twelve made 5.5 ms read as 9.
  return `${clock.hour.toFixed(2)} h, mean ${all.toFixed(2)} ms, sixty frames middle/longest ${of(tens)}, up to ${Math.round(fastest * 3.6)} km/h, at ${car.x.toFixed(0)}, ${car.z.toFixed(0)}, on ${car.ground}\n  processor middle/longest: ${split}; over 8 ms: ${slowest.slice(0, 8).join('; ')}\n  standing: ${still.frame.toFixed(2)}, without the car ${without.frame.toFixed(2)}`;
}
