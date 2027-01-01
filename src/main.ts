// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three/webgpu';
import { Rain } from './render/rain';
import { World } from './world/world';
import { Weather } from './world/weather';
import { street } from './render/street';
import { light, loadAir, setAir, setHour, time, toSun } from './render/light';
import { Shadows } from './render/shadows';
import { makeBedrock } from './render/bedrock';
import { makeGround, reliefTexture } from './render/ground';
import { makeBuildings } from './render/buildings';
import { makeSites } from './render/sites';
import { Sites } from './play/simsites';
import { makeCars } from './render/cars';
import { MAPS } from './world/maps.ts';
import { Tab } from './ui/town_map.ts';
import { loading } from './ui/loading.ts';
import { makePeople } from './render/people';
import { WashView } from './render/wash';
import { Litter } from './render/litter';
import { Shades } from './render/shades';
import { Bores } from './render/bores';
import { dirt, pavedMaterial } from './render/roads';
import { makeLow } from './render/low';
import { makeTrees } from './render/trees';
import { makeCover } from './render/cover';
import { makeLake } from './render/water';
import { Wake } from './render/wake';
import { makeSky } from './render/skydome';
import { BrushMark } from './render/brush_mark';
import { LandLight } from './render/land_light';
import { RingMark } from './render/ring_mark';
import { ScooterView } from './render/scooter_view';
import { Fly } from './play/fly';
import { Shaper } from './play/shaper';
import { SimLand } from './play/simland';
import { SimPlanter } from './play/simplanter';
import { SimMarker } from './play/simmarker';
import { SimZoner } from './play/simzoner';
import { SimFields } from './play/simfields';
import { SimPlacer } from './play/simplacer';
import { modelOf } from './buildings/site';
import { ownRoads, stock, type Stock } from './ui/catalogue';
import { Tape } from './play/tape';
import { Overlook } from './play/overlook';
import type { Sim } from './sim/sim.ts';
import type { OwnId, RoadId } from './roads/kinds.ts';
import * as own from './roads/own.ts';
import { openRoadBuilder } from './ui/road_builder';
import { Newest } from './sim/newest';
import type { Player } from './drive/city.ts';
import { Clock } from './life/clock.ts';
import { Menu } from './ui/menu';
import { SignBoard } from './ui/signs.ts';
import { Top } from './ui/top';
import { Front } from './ui/front';
import { give } from './ui/give';
import { Phone } from './ui/phone/phone.ts';
import { CityWork } from './drive/city_work.ts';
import { CityCrew } from './render/city_crew.ts';
import { Views } from './ui/views.ts';
import { itemFor, WHEELS, newsOf, type CityAnswer } from './ui/phone/city.ts';
import type { Deed } from './ui/phone/source.ts';
import { loadSettings, SHARPNESS } from './ui/settings.ts';
import { HANDHELD, upright } from './ui/handheld.ts';
import { HandBar } from './ui/hand_bar.ts';
import { yieldSoon } from './ui/yield.ts';
import { screenPad } from './drive/screen_pad';
import { Fingers } from './play/fingers';
import { waterBy, type Berth } from './play/berth';
import { Scooter } from './play/scooter';
import { Drive } from './drive/drive';
import { Duty } from './drive/duty';
import { glows, JobMarks } from './render/job_marks';
import { GarbageBins } from './render/garbage_bins';
import { StuckRings } from './render/stuck_rings';
import { YardBins } from './drive/yard_bins.ts';
import { Town } from './drive/town';
import { DrivenView, isDetailed } from './render/driven';
import { layMist, setMist } from './render/mist';
import { MistMap, mistiness } from './world/mist';
import { showPressed } from './render/pressed';
import { MarksView, showSand, showSwept } from './render/traces';
import { EScooterView } from './render/e_scooter_view';
import { HelicopterView } from './render/helicopter_view';
import { loadSpecials } from './render/specials';
import { Figure } from './render/figure';
import { Worked } from './render/worked';
import { Smoke } from './render/smoke.ts';
import type { HomeHours } from './sim/smoke.ts';
import { Zoned } from './render/zoned';
import { drawAll } from './render/first';
import { handOver, sparing, upload } from './render/pictures';
import { gathered } from './render/gathered.ts';
import { shadersAsText } from './render/shader_text.ts';
import { controls } from './play/pad';
import { SimCity } from './play/simcity';
import { SimBuilder } from './play/simbuild';
import { SimInspector } from './play/siminspect';
import { openEconomy } from './ui/economy/window';
import type { EconomySource } from './ui/economy/source';
import { worldOf } from './sim/pieces';
import { pack, unpack } from './sim/file';
import { add, drop, kept, name, notes, open, saves } from './sim/shelf';
import { startSim } from './sim/sim';
import { around, PLACES, RainHeard, shelter } from './audio/heard';
import { Sound } from './audio/sound';
import { TownSounds } from './audio/town_sounds';
import { stepSound } from './drive/walker';
import { rests } from './render/windows';
import { Splash } from './render/splash';
import { Pace } from './render/pace.ts';
import { Wheel } from './ui/wheel';

const element = (id: string) => document.getElementById(id)!;
function report(why: unknown): void {
  loading.done();
  const box = element('stop'); box.textContent = why instanceof Error ? why.message : String(why); box.style.display = 'grid';
}
/** The graphics card is gone, as when a phone took it back: the page starts again, but not twice within a minute. */
let gone = false;
function lost(): void {
  if (gone) return; gone = true;
  const again = () => { let last = 0; try { last = Number(sessionStorage.getItem('metrum.lost')); sessionStorage.setItem('metrum.lost', String(Date.now())); } catch {} if (Date.now() - last > 60000) location.reload(); else stop('The graphics card gave up. Load the page again.'); };
  if (document.hidden) document.addEventListener('visibilitychange', again, { once: true }); else again();
}
/** A kept view, unless something in it is no number. */
const seenFrom = (view: readonly number[] | undefined) => (view?.length === 6 && view.every(Number.isFinite) ? view as readonly [number, number, number, number, number, number] : undefined);
function stop(why: string): never {
  report(why);
  throw new Error(why);
}
const asked = new URLSearchParams(location.search);
/** Where the browser keeps which map was played last. */
const LAST = 'metrum.map';
/** The phone does not ring while the clock runs faster. */
const RINGS_TO = 8;
/** What the phone needs of whoever runs the city. */
export interface CityLine { ask(question: 'get_city_news'): Promise<CityAnswer>; order(what: 'set_player_is_told_of_dead', on: boolean): Promise<unknown>; economy(): void }

/** Tells the simulation of the player's road types, all of them, and lists them as it finds them. */
async function ownTypes(sim: Sim, types: readonly own.OwnType[]): Promise<void> { own.hold(types, await sim.ask<own.Verdict[]>('road_own', types.map(own.telling))); ownRoads(); }
/** Opens the window where one is made or changed; done, it is in hand. */
function makeRoad(sim: Sim, menu: Menu, what: 'road' | 'path' | OwnId, like: RoadId): void {
  const was = own.owned().find(t => t.id === what), put = async (types: readonly own.OwnType[], key?: string) => { if (!own.keep(types)) return 'The browser has no room to keep it'; await ownTypes(sim, types); menu.anew(key); return undefined; };
  const others = own.owned().filter(t => t !== was), type = was ? structuredClone(was) : own.begun(own.freeId(), what === 'path', like);
  openRoadBuilder(type, { check: t => sim.ask<own.Verdict>('road_check', own.telling(t)), save: t => put(was ? own.owned().map(o => (o === was ? t : o)) : [...others, t], `type:${t.id}`), ...(was ? { remove: () => put(others) } : {}) });
}

/** The bottom menu, and the pointer and keys of what is in hand. */
function cityControls(builder: SimBuilder, marker: SimMarker, placer: SimPlacer, fields: SimFields, worked: Worked, shaper: Shaper, planter: SimPlanter, zoner: SimZoner, inspector: SimInspector, signs: SignBoard, fetch: (type: string) => void, make: (what: 'road' | 'path' | OwnId, like: RoadId) => void, over: Overlook, canvas: HTMLElement, on: () => boolean, pause: () => void): Menu {
  /** Nothing is in hand. */
  let free = true;
  const menu = new Menu(element('menu'), element('tip'), {
    drawing: builder.drawing, shaper, planter, zoner, marker, make: what => make(what, builder.kind), redraw: keep => { if (!keep) builder.cancel(); builder.change(); },
    take: (item, bulldoze) => {
      free = (!item || Boolean(item.edits)) && !bulldoze; inspector.close(); inspector.roads = Boolean(item?.edits);
      builder.finish(); fields.finish(); placer.finish(); worked.show(Boolean(item?.land)); shaper.take(item?.shapes); planter.take(item?.plants); zoner.take(item?.zone); marker.take(item?.mark); builder.removing = bulldoze;
      if (item?.building) { placer.type = item.building; placer.change(); fetch(item.building); }
      if (item?.road) marker.road = builder.kind = item.key.slice('type:'.length) as RoadId;
      if (item?.road || bulldoze) builder.begin();
    },
  });
  const point = (e?: PointerEvent) => { const to = e && place(e); if (e) { loosen(e.shiftKey); zoner.whole = builder.broken = e.ctrlKey; } zoner.move(to); builder.move(to); marker.move(to); placer.move(to); fields.move(to); shaper.move(to); planter.move(to); canvas.style.cursor = free && !e?.buttons && (inspector.hover(to) || e && signs.over(e.clientX, e.clientY)) ? 'pointer' : ''; };
  const loosen = (on: boolean) => { builder.loose = placer.loose = on; };
  const place = (e: PointerEvent | WheelEvent): [number, number] => [(e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2];
  let pressed: { x: number; y: number; button: number; dragged: boolean } | undefined;
  canvas.addEventListener('pointerdown', e => { if (!on()) return; e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); canvas.setPointerCapture(e.pointerId); pressed = { x: e.clientX, y: e.clientY, button: e.altKey && e.button === 0 ? 1 : e.button, dragged: false }; if (fields.on) { if (pressed.button === 0) { point(e); fields.press(); } } else if (shaper.shape && pressed.button !== 1) { point(e); shaper.press(pressed.button === 2); } else if (planter.what && pressed.button === 0) { point(e); planter.press(); } else if (zoner.use && pressed.button === 0) { point(e); zoner.press(); } else if (pressed.button === 0 && !free) { point(e); placer.press(); builder.press(); } });
  canvas.addEventListener('pointermove', e => {
    if (!on()) return;
    if (free && pressed?.button === 0 && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 4) pressed.dragged = true;
    if (pressed && pressed.button !== 0 && !(shaper.shape && pressed.button === 2)) {
      if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 4) pressed.dragged = true;
      if (pressed.dragged) over.turn(e.movementX, e.movementY);
    }
    point(e);
  });
  canvas.addEventListener('pointerup', e => {
    if (!on() || !pressed) return;
    const { button, dragged } = pressed; pressed = undefined;
    if (fields.on) { if (button === 0) { point(e); fields.release(); } else if (button === 2 && !dragged) fields.cancel(); return; }
    if (shaper.shape) { if (button !== 1) { point(e); shaper.release(); } return; }
    if (planter.what && button === 0) { point(e); planter.release(); return; }
    if (zoner.use && button === 0) { point(e); zoner.release(); return; }
    if (free && button === 0) { if (!dragged && !signs.click(e.clientX, e.clientY)) inspector.click(...place(e)); return; }
    if (button === 0) { point(e); if (placer.type) placer.click(); else if (marker.on) void marker.click(); else builder.release(); } else if (button === 2 && !dragged && !zoner.cancel() && !builder.cancel()) menu.back();
  });
  canvas.addEventListener('pointercancel', () => { pressed = undefined; shaper.release(); planter.release(); zoner.cancel(); if (!builder.removing) builder.release(); });
  canvas.addEventListener('pointerleave', () => { if (on() && !pressed) point(); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  let rolled = 0;
  canvas.addEventListener('wheel', e => {
    if (!on()) return;
    e.preventDefault();
    if ((shaper.shape || planter.what) && (e.ctrlKey || e.shiftKey)) {
      // Shift turns a wheel sideways on some systems; a trackpad comes in many small steps.
      const by = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; rolled -= Math.abs(by) >= 50 ? Math.sign(by) : by / 40;
      const steps = Math.trunc(rolled); rolled -= steps;
      if (steps && planter.what) { if (e.ctrlKey) { planter.widen(steps); menu.renew(); } else menu.turn(-steps); } else if (steps) { if (e.ctrlKey) shaper.widen(steps); else menu.use('terrain', `shape:${shaper.turn(steps)}`); }
      return;
    }
    over.zoom(Math.min(Math.max(e.deltaY, -120), 120) * (e.ctrlKey ? 0.008 : 0.0018), ...place(e));
  }, { passive: false });
  const shift = (e: KeyboardEvent) => { if (e.key === 'Shift' && on()) { loosen(e.type === 'keydown'); builder.change(); placer.change(); } if (e.key === 'Control' && on()) zoner.whole = e.type === 'keydown'; };
  addEventListener('keyup', shift);
  addEventListener('keydown', e => {
    shift(e);
    if (!on()) return;
    if (fields.on && (e.code === 'Backspace' || ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ'))) { e.preventDefault(); fields.back(); } else if (e.metaKey || e.ctrlKey) {
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); builder.cancel(); zoner.cancel(); shaper.release(); planter.release(); if (e.shiftKey) builder.redo(); else builder.undo(); marker.change(); placer.change(); planter.change(); }
    } else if (e.code === 'PageUp' || e.code === 'PageDown') { e.preventDefault(); builder.lift(e.code === 'PageUp' ? 1 : -1); } else if (marker.on && (e.code === 'BracketLeft' || e.code === 'BracketRight')) marker.widen(e.code === 'BracketRight' ? 1 : -1); else if (e.repeat || e.altKey) return;
    else if (e.code === 'Escape') { if (!fields.cancel() && !shaper.cancel() && !zoner.cancel() && !builder.cancel() && !placer.cancel()) { if (menu.closed) pause(); else menu.back(); } } else if (e.code === 'KeyG' && shaper.shape) { shaper.harden(); menu.renew(); } else if (e.code === 'Enter') { if (placer.waits) placer.build(); else builder.build(); } else menu.key(e.code);
  });
  return menu;
}

/** Longest wait for the nearby squares, in milliseconds. */
const LONGEST = 15_000;
async function start(): Promise<void> {
  if (!navigator.gpu) stop('This browser cannot draw the game. Use a current Chrome, Edge or Safari.');
  if (!await navigator.gpu.requestAdapter()) stop('The browser cannot use the graphics card of this computer. Turn on graphics acceleration in its settings, or use another browser.');
  sparing(); if (HANDHELD) shadersAsText();
  // Smoothed edges took a phone half of its time in a forest; its pixels are small.
  const renderer = new THREE.WebGPURenderer({ antialias: !HANDHELD, alpha: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; const lit = new LandLight(renderer);
  const id = MAPS.find(m => m.id === (asked.get('map') ?? (asked.has('still') ? '' : localStorage.getItem(LAST))))?.id ?? MAPS[0]!.id;
  // The player's city on this map, or a new one. `?town=NAME`: that of the folder public/sim/NAME, which is not kept.
  const sim = startSim(), town = asked.get('town'), cities = new Map((await notes()).map(n => [n.map, n])); sim.arrives = share => loading.part(share); sim.load(town ? { folder: town } : { map: id });
  const sound = new Sound(why => console.error('A sound failed', why));
  const [world, trees, wild] = await Promise.all([sim.land().then(worldOf, (e: Error) => stop(e.message)), makeTrees(), town ? undefined : World.wild(id), renderer.init(), loadAir()]);
  if (wild) { world.header.home = wild.home; world.header.start = wild.start; }
  document.body.prepend(renderer.domElement); loading.next('Forest and water');
  const camera = new THREE.PerspectiveCamera(75, 1, 0.3, world.header.size * 3 + 6000), scene = new THREE.Scene();
  upload(renderer);
  const relief = reliefTexture(world);
  const worked = new Worked(world), [ground, low] = await Promise.all([makeGround(world, renderer, relief, worked), makeLow(world, relief)]);
  const wake = new Wake(world, relief), cover = await makeCover(world, ground.picture, relief, wake), rock = makeBedrock(world, ground.picture, relief);
  yieldSoon();
  renderer.onDeviceLost = why => { console.error('The graphics card is gone:', JSON.stringify(why)); lost(); };
  // Safari does not always say so when a phone takes its card back: asked, it fails.
  if (HANDHELD) { const { device } = renderer.backend as unknown as { device: GPUDevice }; gathered(device); setInterval(() => { device.pushErrorScope('validation'); device.popErrorScope().catch(lost); }, 2000); }
  const warm = { mesh: (o: THREE.Mesh) => renderer.compileAsync(o, camera, scene), picture: (t: THREE.Texture) => handOver(renderer, t), hurry: () => loading.up };
  upload(renderer);
  loading.next('Roads'); const roadside = await street(world.half, warm);
  loading.next('Cars and people');
  const buildings = makeBuildings(() => shadows.stir(), warm), shades = new Shades(), cars = await makeCars(shades, warm), people = await makePeople(shades, warm), things = makeBuildings(() => shadows.stir(), warm), trial = makeBuildings(() => {}, warm), grounds = (loading.next('Building sites'), await makeSites(warm)), cut = makeBuildings(() => shadows.stir(), warm, true);
  const sites = new Sites({ sites: grounds, cut, cars, people, shades, street: roadside }, (x, z) => world.ground(x, z));
  const bores = new Bores(), shadows = new Shadows([trees.casters, low.casters, buildings.casters, things.casters, roadside.casters, grounds.casters, cut.casters, bores.casters], (x, z) => world.ground(x, z)), heavens = makeSky(world.header.lake);
  cover.roots.worked = worked.grows;
  const lake = makeLake(world, relief, wake, cover.beds, camera), mists = new MistMap(world), layMists = () => layMist(mists, world.header.lake, world.half); layMists();
  const zoned = new Zoned(world), smoke = new Smoke(), city = new SimCity(sim, world, { roadside, bores, zoned, smoke, worked, ground, cover, lake, mist: (a, b, c, d) => { mists.lay(a, b, c, d); layMists(); }, trees, low, buildings, things, sites, cars, paved: pavedMaterial(ground.colour, ground.lawn), stir: () => shadows.stir() }, wild?.plants ?? new Map());
  scene.add(city.group, things.group, trial.group, zoned.group, smoke.mesh);
  loading.next('Jet ski'); const scooter = new Scooter(world), ride = await ScooterView.load(scooter, world, wake);
  scene.add(ride.group, heavens.mesh, ground.mesh, rock.group, buildings.group, trees.group, low.group, cover.group, lake.mesh, shades.mesh, cars.group, people.group, grounds.group, cut.group); lake.unseen.push(low.group, cover.group, things.group, people.group, shades.mesh, cut.group);

  const pace = new Pace(), settings = loadSettings(), size = () => {
    if (!innerWidth || !innerHeight) return;
    // The game is drawn at most 1728 wide until the picture is sharpened up from it.
    const share = Math.min(devicePixelRatio, SHARPNESS[settings.sharpness] / innerWidth, 1.5) * pace.share;
    renderer.setPixelRatio(share); renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  };
  addEventListener('resize', size); size();

  const fly = new Fly(camera, world, renderer.domElement), home = (town ? undefined : seenFrom(cities.get(id)?.view)) ?? world.header.home, { start } = world.header;
  const views: Record<string, readonly [number, number, number, number, number, number]> = {
    blades: [-360, 88.4, 0, -0.8, -0.45, 0], meadow: [-360, 89.31, 0, -0.8, -0.16, 0],
    field25: [-360, 112.61, 0, -0.8, -0.82, 0], field60: [-360, 147.61, 0, -0.8, -0.82, 0],
    field350: [-360, 437.61, 0, -0.8, -0.82, 0], verge: [-360, 90, 104, 2.3, -0.24, 0],
    ridge: [820, 122.49, -180, 0.2, -0.36, 0], bank: [500, 82.74, 36, 2.75, -0.29, 0],
    moss: [-140, 87, 400, 0.8, -0.28, 0], grove: [-500, 92.57, 500, -0.5, -0.28, 0],
    granite: [800, 112.86, -100, 1, -0.28, 0], reeds: [500, 82.22, 40, 2, -0.22, 0],
    over: [-360, 130, 0, -0.8, -0.3, 0], lawn: [-360, 92, 0, -0.8, -0.12, 0], down: [-360, 330, 0, -0.8, -1.5, 0], bog: [555, 85, -643, 0.7, -0.75, 130], bogside: [600, 88.5, -600, 0.8, -0.2, 0],
    ground: [home[0], world.top(home[0], home[2]) + 2, home[2], home[3], -0.15, 0],
    air: [home[0], world.ground(home[0], home[2]) + 350, home[2], home[3], -0.77, 0],
    above: [0, world.header.high + world.half / Math.tan(camera.fov * Math.PI / 360), 0, 0, -Math.PI / 2, 0],
    home, high: [home[0], home[1], home[2], home[3], home[4], 350],
    sunset: [420, 84, 330, 0.64, 0.02, 60], lake: [330, 82, 330, -1.1, -0.12, 60], shore: [120, 84, 290, -1.6, -0.10, 30], forest: [420, 100, 60, 0.6, -0.15, 25],
    moon: [387, 84, 250, 2.58, 0.2, 0], lake2: [300, 82, 300, -1.1, -0.05, 0], lake25: [300, 105, 300, -1.1, -0.35, 0], lake350: [387, 80, 250, 0.4, -0.8, 380], lake900: [387, 80, 250, 0.4, -1.2, 960],
    edge: [92, 80, 300, -0.5, -0.35, 12], inlet: [246, 80, 150, -0.7, -0.35, 14], pond: [555, 85, -643, 0.7, -0.25, 110], pond25: [555, 85, -643, 0.7, -0.6, 45], woods: [250, 150, -250, 0.5, -0.3, 200],
  };
  const seen = asked.get('view') ?? 'home', free = seen.split(',').map(Number); fly.view(views[seen] ?? (free.length === 6 && free.every(Number.isFinite) ? free as [number, number, number, number, number, number] : home));

  const over = new Overlook(camera, world), tape = new Tape(world, over, element('say')), mark = new BrushMark(world), shaper = new Shaper(new SimLand(sim, world), world, over, mark, tape, element('amount')), ring = new RingMark(ground.mesh.geometry, ground.cursor);
  const builder = new SimBuilder(sim, over, tape), marker = new SimMarker(sim, over, tape), placer = new SimPlacer(sim, over, tape), fields = new SimFields(sim, over, tape), planter = new SimPlanter(sim, world, over, ring, tape, element('amount')), zoner = new SimZoner(sim, over, tape, zoned, () => sim.whole && city.whole);
  scene.add(tape.mesh, mark.mesh, ring.mesh);
  const apply = () => { sound.volume = settings.volume; element('fps').hidden = !settings.rate; }; apply();
  document.addEventListener('click', e => { const b = (e.target as Element).closest('button'); if (b) sound.play(b.classList.contains('tile') ? 'ui.tool_select' : 'ui.click'); }, { capture: true });
  // A press that is refused says why by the pointer.
  renderer.domElement.addEventListener('pointerdown', e => { const say = element('say'); if (e.button === 0 && doing === 'city' && say.style.display === 'block' && say.hasAttribute('data-bad')) sound.play('ui.error'); });
  const look = new THREE.Vector3(), ear = { x: 0, y: 0, z: 0, right: [1, 0, 0] as [number, number, number], far: 0, high: 0, over: 0 }; const rained = new RainHeard(sound); let unheard = 1, woods = 0;
  const listen = (seconds: number) => {
    const { x: ex, y: ey, z: ez } = camera.position; rained.hear(seconds, weather.rain, shelter(ey - world.ground(ex, ez), drive.inside), woods, front.up || !(clock.speed || drive.on || doing === 'ride'));
    const riding = doing === 'ride', { speed, jet, airborne, landed } = scooter;
    sound.hold('world.drive.jet_engine', riding ? 0.35 + 0.65 * jet : 0, 0.62 + 0.5 * jet + speed / 120 + (airborne ? 0.12 : 0));
    sound.hold('world.drive.jet_water', riding && !airborne ? THREE.MathUtils.smoothstep(speed, 1, 16) : 0, 0.8 + speed / 60);
    sound.hold('world.drive.scooter_wind', riding ? Math.min(speed / 30, 1) ** 1.8 : 0, 0.85 + speed / 90);
    if (riding && landed > 1) sound.play('world.drive.hull_slap', Math.min(landed / 5, 1));
    const { x, y, z } = camera.position, m = camera.matrixWorld.elements, { at, far } = rests([x, y, z], camera.getWorldDirection(look).toArray(), (a, b) => world.ground(a, b)), runs = !front.up && clock.speed > 0;
    ear.x = x; ear.y = y; ear.z = z; ear.right[0] = m[0]!; ear.right[1] = m[1]!; ear.right[2] = m[2]!; ear.far = far; ear.high = y - world.ground(x, z); ear.over = y - at[1];
    towns.step(seconds, ear, cars.moves, people, city, clock.hour, front.up ? 0 : clock.speed, drive.hush);
    if ((unheard += seconds) < 0.5) return;
    unheard = 0;
    const levels = around(at[0], at[2], far, light.height, weather.rain, city.stands, city.buildings, (a, b) => world.wet(a, b));
    woods = levels.woods; for (const id of PLACES) sound.hold(id, id === 'ambience.city.near' && !runs ? 0 : levels[id] * drive.hush, 1, 0.6);
  };
  const clock = new Clock(); clock.speed = 1; const tell = new Newest((numbers: readonly number[]) => sim.ask('player_here', ...numbers), () => {});
  /** The traffic hears where the player is, and once that there is nobody. */
  let was = 0; const here = (players: readonly Player[]) => { if (players.length || was) tell.ask(players.flatMap(p => [p.x, p.y, p.z, p.heading, p.long, p.wide, p.speed, p.siren ? 1 : 0])); was = players.length; };
  loading.next('Helicopter');
  const models = [...cars.models.filter(m => m.make.share), ...await loadSpecials()].filter(isDetailed), driven = new DrivenView(models, shades), kick = await EScooterView.load(shades), yard = new YardBins((...question) => sim.ask(...question)), binned = await GarbageBins.load(shades), ways = new Town(world, city, here, cars.moves, cars.models.map(m => m.make), yard), helicopter = await HelicopterView.load({ dry: (x, z) => ways.sand(x, z), level: (x, z) => ways.height(x, z, Infinity) }, shades), towns = new TownSounds(sound, cars.models.map(m => m.make.high > 3), (x, y, z) => stepSound(ways, x, y, z)), marks = await JobMarks.load(await Figure.all(scene, warm), shades), duty = new Duty(sim, ways, marks, sound), drive = new Drive(ways, people, cars.hits, models, driven, sound, renderer.domElement, await Figure.all(scene, warm), shades, helicopter, kick, duty, () => sites.mouths(), () => mode('city'), () => begin()); const wheels = new MarksView(drive.traces.marks); const litter = new Litter(city, world); ways.moved = area => { litter.change(area); yard.changed(area); }; const washing = new WashView(buildings); scene.add(litter.group, binned.group, washing.group, wheels.mesh, marks.group, driven.group, helicopter.group, kick.group); await helicopter.ready(warm); await driven.ready(renderer); await marks.ready(warm); await binned.ready(warm); await kick.ready(warm); await ride.ready(warm); await warm.mesh(wheels.mesh);
  const wheel = new Wheel({ weather: () => sim.now?.sky.chosen ?? -1, choose: w => { sim.order(...(w < 0 ? ['weather_automatic'] as const : ['weather_choose', w] as const)).catch((why: unknown) => console.error(why)); }, busy: () => front.up || loading.up || doing !== 'city' || document.getElementById('types') !== null });
  const work = new CityWork(ways, cars.models.map(m => m.make.name), (x, z, reach, most) => sim.ask('job_bins', x, z, reach, most), () => city.buildings.some(b => b.type === 'katuvarikko')), crew = await CityCrew.load(shades); scene.add(crew.object); await crew.ready(warm);
  const helpers = [duty.jobs.helper, work.helper], rings = new StuckRings(glows); scene.add(rings.group); await warm.mesh(rings.mesh);
  const splash = new Splash((x, z) => ways.road(x, z, 0.5), (id, level) => sound.play(id, level)); scene.add(splash.group);
  type Mode = 'city' | 'fly' | 'ride' | 'drive_on';
  let doing: Mode = 'fly';
  const inspector = new SimInspector(sim, city, over, tape, camera, lit), signs = new SignBoard(sim, renderer.domElement, (x, z) => void inspector.openAt(x, z), (x, z, around) => over.goTo(x, z, around)), menu = cityControls(builder, marker, placer, fields, worked, shaper, planter, zoner, inspector, signs, type => void trial.fetch(modelOf(type)), (what, like) => makeRoad(sim, menu, what, like), over, renderer.domElement, () => doing === 'city' && !front.up && !wheel.open, () => front.open(false)); menu.hidden = true;
  /** On a phone: the city is under the fingers, and buttons stand for keys. */
  const touched = () => !front.up && (doing === 'city' || doing === 'drive_on' && !drive.on), bar = HANDHELD ? new HandBar() : undefined; if (HANDHELD) new Fingers(renderer.domElement, over, touched, (x, y) => { const at: [number, number] = [x / innerWidth * 2 - 1, 1 - y / innerHeight * 2]; return doing === 'city' && (fields.on ? fields.grips(at) : Boolean(shaper.shape || planter.what || zoner.use) || placer.grips(at) || builder.grips(at)); }); builder.touch = placer.touch = fields.touch = HANDHELD;
  marker.sized = () => menu.renew(); inspector.deed = builder.deed = marker.deed = placer.deed = fields.deed = planter.deed = zoner.deed = id => sound.play(id);
  planter.show = plants => city.trial(plants); placer.show = b => trial.show(b ? [b] : []); placer.needs = area => fields.begin(area); inspector.change = (id, corners) => fields.change(id, corners);
  let phone: Phone | undefined;
  /** Gives the player the phone, once there is a city that can tell its news. */
  const connect = (line: CityLine) => {
    const button = element('phone-open'), take = (deed: Deed) => { const at = itemFor(deed); if (at) { phone!.close(); mode('city'); menu.use(...at); } };
    const wheel = (name: string) => { const { x, z } = over.pivot, { yaw } = over; mode('drive_on'); if (drive.take(name, x, z, yaw)) { document.body.classList.remove('placing'); return undefined; } mode('city'); return 'There is no road to drive on'; };
    phone = new Phone({
      news: async () => { const told = await line.ask('get_city_news'); rings.show(told.jams, told.stranded.junctions); return newsOf(told); }, look: at => { mode('city'); over.goTo(at.x, at.z, 60); },
      can: deed => deed === 'open_economy' || deed in WHEELS || itemFor(deed) !== undefined, act: async deed => { const name = WHEELS[deed]; if (name) return wheel(name); if (deed === 'open_economy') line.economy(); else take(deed); return undefined; },
      economy: line.economy, tellOfDead: on => { line.order('set_player_is_told_of_dead', on).catch((why: unknown) => console.error(why)); }, buzz: () => sound.play('ui.phone'),
      mayRing: () => !front.up && doing === 'city' && clock.speed <= RINGS_TO, light: on => button.classList.toggle('news', on),
    });
    // Where both do not fit, the one opened last stays.
    const sheet = () => document.querySelector('#menu > :is(.panel,.strip)'), clash = () => { const open = sheet(); return open !== null && phone!.right + 8 > open.getBoundingClientRect().left; };
    const toggle = () => { if (!phone!.up && clash()) while (!menu.closed) menu.back(); phone!.toggle(); };
    new MutationObserver(() => { if (phone!.up && clash()) phone!.close(); }).observe(element('menu'), { childList: true });
    button.hidden = false; button.addEventListener('click', () => { button.blur(); toggle(); });
    addEventListener('keydown', e => { if (e.code === 'Tab' && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !front.up) { e.preventDefault(); toggle(); } });
  };
  /** Where the jet ski is put on the water. */
  let berth: Berth = start;
  /** Begins with what the list of vehicles says, by a place or by where the player is. */
  const begin = (at?: { x: number; z: number }) => {
    const from = at ?? (doing === 'ride' ? scooter : drive.on ? drive.at : over.pivot), yaw = doing === 'ride' ? scooter.heading : drive.on ? drive.at.yaw : over.yaw, { x, z } = from;
    if (drive.sails) { if (doing === 'ride') drive.shut(); else { berth = waterBy((a, b) => world.lakeDepth(a, b), x, z, yaw) ?? start; mode('ride'); } return; }
    if (doing === 'ride') mode('drive_on'); if (drive.begin(x, z, yaw)) document.body.classList.remove('placing');
  };
  /** The view over a place that the player leaves. */
  const back = (x: number, y: number, z: number, yaw: number) => { camera.fov = 75; camera.updateProjectionMatrix(); fly.view([x, y, z, yaw, over.pitch, over.far]); };
  const legend = new Views(element('views-open'), mode => sim.ask('get_environment_view', mode));
  addEventListener('keydown', e => { const at = ['Digit7', 'Digit8', 'Digit9'].indexOf(e.code); if (at >= 0 && doing === 'city' && menu.closed && !front.up && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) legend.show(at); });
  const mode = (next: Mode) => {
    if (next === doing) return; legend.show(0);
    if (doing === 'drive_on') { document.body.classList.remove('placing'); if (drive.on) { const { x, y, z, yaw } = drive.at; drive.stop(); back(x, y, z, yaw); } else { fly.yaw = over.yaw; fly.pitch = over.pitch; } }
    if (doing === 'ride') { ride.group.visible = false; wake.leave(); drive.plants.lift(); back(scooter.x, scooter.y, scooter.z, scooter.heading); }
    if (doing === 'city') { fly.yaw = over.yaw; fly.pitch = over.pitch; }
    drive.list(next === 'drive_on' ? 'choice' : next === 'ride' ? 'ski' : undefined); inspector.close(); phone?.close(); wheel.close(); doing = next; fly.active = next === 'fly'; menu.hidden = next !== 'city';
    element('drive_on').setAttribute('aria-pressed', String(next === 'drive_on' || next === 'ride'));
    if (next === 'ride') { ride.group.visible = true; scooter.place(berth.x, berth.z, berth.heading, time.value); ride.begin(); }
    if (next === 'drive_on') { document.body.classList.add('placing'); over.begin(fly.yaw, fly.pitch); }
    if (next === 'city') over.begin(fly.yaw, fly.pitch);
  };
  element('drive_on').addEventListener('click', () => { element('drive_on').blur(); mode(doing === 'drive_on' || doing === 'ride' ? 'city' : 'drive_on'); });
  renderer.domElement.addEventListener('click', e => { if (doing !== 'drive_on' || drive.on) return; const at = over.pick(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); if (!at) return; if (drive.sails) begin(at); else if (drive.start(at.x, at.z, over.yaw, camera.position)) document.body.classList.remove('placing'); else drive.tell('There is no road here'); });
  const letGo = () => { fields.finish(); builder.cancel(); zoner.cancel(); shaper.release(); planter.release(); };
  /** Keeps the simulation's city, unless it was given or nothing has happened since the last time; says so when it could not. */
  let keeping = '', leaving = false, last = Promise.resolve(false);
  /** Whether the store has the city as it is now. */
  const keep = (): Promise<boolean> => {
    if (town || leaving || sim.refused || asked.has('still') || !sim.count) return Promise.resolve(false);
    const { day, minute, residents, money } = sim.now, mark = [day, minute, money, sim.orders].join(); if (mark === keeping) return last; keeping = mark;
    const { x, y, z } = camera.position, view = doing === 'city' ? [over.pivot.x, over.pivot.y, over.pivot.z, over.yaw, over.pitch, over.far] : [x, y, z, fly.yaw, fly.pitch, 0];
    return last = sim.save(id, view).then(why => {
      const told = element('unsaved'); told.hidden = !why; if (why) { keeping = ''; console.error('The city was not saved:', why); told.textContent = why.includes('Quota') ? 'The browser has no room left to save the city' : 'The city could not be saved'; } else cities.set(id, { map: id, day, residents, at: Date.now(), view });
      return !why;
    });
  };
  const tried = (does: Promise<void>, failed: string) => does.then(() => '', (why: unknown) => { console.error(failed, why); return String(why).includes('Quota') ? 'The browser has no room left' : failed; });
  /** A file that waits for a second press. */
  let packed: { key: string; file: File } | undefined;
  const tab = new Tab(), centre = { x: home[0], z: home[2] }, wet = (x: number, z: number) => world.wet(x, z);
  /** Keeps the browser's tab up with the town. */
  const signal = () => { if (front.title) tab.rest(); else if (sim.count && (city.stood.length || !sim.now.buildings)) tab.show(MAPS.find(m => m.id === id)!.name, city.buildings, centre, wet); };
  const front: Front = new Front(element('front'), {
    map: id, maps: MAPS, settings, refused: () => sim.refused, apply: () => { apply(); size(); },
    about: map => {
      const n = cities.get(map); return n && `Day ${n.day}, ${n.residents} ${n.residents === 1 ? 'resident' : 'residents'}`;
    },
    play: map => {
      localStorage.setItem(LAST, map); if (map !== id || town) { void keep().then(() => { location.search = `?map=${map}`; }); return; }
      // A page that is loaded again goes straight back to the city.
      if (!asked.has('map')) { asked.set('map', map); history.replaceState(null, '', `?${asked}`); }
      if (front.title) { fly.view(home); over.begin(home[3], home[4]); }
      front.close();
    },
    clear: map => { void drop(map).then(() => { cities.delete(map); if (map === id) { leaving = true; location.reload(); } }); },
    saves,
    offered: () => town || sim.refused || !sim.count ? undefined : `${MAPS.find(m => m.id === id)!.name}, day ${sim.now.day}`,
    save: async called => await keep() ? tried(name(cities.get(id)!, called), 'The city could not be saved') : 'The city could not be saved',
    load: async save => {
      const old = await sim.check(save.map); if (old) return old;
      // Another map's city is kept; the one this takes the place of has been given up.
      if (save.of !== id) await keep(); leaving = true;
      const why = await tried(open(save), 'The save could not be loaded'); if (why) { leaving = false; return why; }
      localStorage.setItem(LAST, save.of); const to = `?map=${save.of}`; if (location.search === to) location.reload(); else location.search = to; return '';
    },
    give: async what => {
      if (typeof what === 'string' && !await keep()) return 'The city could not be saved';
      let ready = true; const save = typeof what === 'string' ? { ...cities.get(id)!, of: id, name: what } : what, key = `${save.map} ${save.name} ${save.at}`;
      const why = await tried((async () => { if (packed?.key !== key) packed = { key, file: await pack(save, (await kept(save.map))!) }; ready = await give(packed.file); })(), 'The file could not be made');
      if (ready) packed = undefined; return why || (ready ? '' : 'The file is ready, press To file again');
    },
    take: async file => {
      const city = await unpack(file, MAPS.map(m => m.id)).catch((why: unknown) => console.error('The file was not opened:', why)); if (!city) return 'This file is broken or not a city';
      const old = await sim.check(city.city); if (old) return old;
      return tried(add(city.told, city.city), 'The city could not be saved');
    },
    remove: save => tried(drop(save.map), 'The save could not be removed'),
    shown: on => { if (on) { void keep(); wheel.close(); letGo(); inspector.close(); phone?.close(); } fly.active = doing === 'fly' && !on; menu.hidden = on || doing !== 'city'; element('top').hidden = on; drive.rest(on); signal(); },
  });
  element('pause').addEventListener('click', () => { element('pause').blur(); front.open(false); });
  // Slower and faster, also while driving.
  const PACE: Readonly<Record<string, string>> = { Comma: 'slower', NumpadSubtract: 'slower', Period: 'faster', NumpadAdd: 'faster' };
  addEventListener('keydown', e => { const way = PACE[e.code]; if (way && !front.up && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); element(way).click(); } });
  addEventListener('keydown', e => { if (e.code === 'Space' && doing !== 'ride' && !drive.on && !e.repeat) { e.preventDefault(); element('run').click(); } });
  addEventListener('keydown', e => { if (e.code === 'Escape' && doing !== 'city') { e.stopImmediatePropagation(); mode('city'); } }, { capture: true });
  if (!asked.has('still') && !asked.has('ride')) { mode('city'); if (sim.refused || !town && !asked.has('map') && !asked.has('view')) { const [x, y, z, yaw] = home; fly.view([x, y, z, yaw, -0.13, 90]); over.begin(yaw, -0.13); front.open(true); } }
  if (asked.has('ride')) {
    mode('ride');
    // A ride already under way, the same every time, for pictures.
    for (let i = 0; i < 60 * Number(asked.get('ride')); i++) { time.value += 1 / 60; scooter.advance(1 / 60, { gas: 1, turn: i > 300 ? 0.45 : 0, loose: false }); drive.plants.hull(1 / 60, scooter, !scooter.airborne); ride.update(1 / 60, camera); wake.step(renderer, 1 / 60); }
  }

  // Pictures keep to one hour unless they ask for another.
  const paused = asked.has('still'); if (paused || asked.has('hour')) clock.hour = Number(asked.get('hour') ?? 10.483);
  const rain = new Rain(); scene.add(rain.mesh); const weather = new Weather(), picked = asked.get('weather'); if (picked) await sim.order('weather_choose', Number(picked));
  const top = new Top(clock, element); let shown = NaN, cast = NaN, fresh = true;
  setInterval(signal, 5000); setInterval(() => void keep(), 120000); document.addEventListener('visibilitychange', () => { if (document.hidden) void keep(); });

  const eye = new THREE.Matrix4();
  /** `seconds` since the frame before, and those of them in which the city went on. */
  const draw = (seconds = 1 / 120, running = seconds, margin = 1) => {
    const hour = wheel.hour ?? clock.hour; top.show(); top.live(sim.now.residents);
    if (sim.count) weather.step(sim.before.sky, sim.now.sky, sim.share, seconds); setAir(weather); setMist(mistiness(wheel.day ?? sim.now.day, hour, weather), weather.blown); rain.fall(weather, camera.position.y - world.ground(camera.position.x, camera.position.z));
    if (hour !== shown || weather.changed) {
      setHour(hour, weather, renderer); document.body.classList.toggle('night', light.height < 2);
      // Shadows move once the sun has gone a fifteenth of a degree.
      if (!(Math.abs(hour - cast) <= 1 / 225)) { shadows.stir(); cast = hour; }
      shown = hour;
    }
    camera.updateMatrixWorld(); ground.follow(camera); trees.follow(camera.position); low.follow(camera.position);
    roadside.follow(camera, renderer.domElement.height); shadows.step(renderer, camera, toSun.value, fresh || paused); driven.cast(renderer, camera.position);
    heavens.advance(renderer, camera.position, fresh); fresh = false;
    // Far things keep their order in depth when nothing is close to the eye.
    const near = Math.min(Math.max((camera.position.y - world.ground(camera.position.x, camera.position.z)) * 0.08, 0.3), drive.on ? 2 : 6);
    if (Math.abs(near - camera.near) > camera.near * 0.1) { camera.near = near; camera.updateProjectionMatrix(); }
    cover.group.visible = !legend.open; cover.follow(camera); rock.follow(camera); buildings.follow(camera.position, margin); things.follow(camera.position, margin); cut.follow(camera.position); sites.step(camera.position, sim.hours, seconds, running); trial.follow(camera.position); lake.follow(camera);
    if (margin > 1) lake.mesh.visible = true;
    cars.follow(camera, sim.cars, sim.share, seconds, running); people.follow(camera, sim.people, sim.share, seconds, drive.people.met, weather.rain); { const by = drive.on ? drive.at : undefined, { x, z } = by ?? over.pivot, at = camera.position, goes = running ? seconds : 0; work.collect(goes, cars.moves, at.x, at.y, at.z, !drive.on); crew.show(goes, work); yard.step(seconds, at.x, at.y, at.z, at.y - world.ground(at.x, at.z)); binned.show(at, yard, helpers); shades.done(); wheels.draw(); work.sweep(goes, cars.moves, drive.traces.swept, time.value); dirt.value = work.dirt; showSwept(drive.traces.swept, x, z); showPressed(drive.plants); if (drive.sand.follow(seconds, x, z, sim.hours / 24)) showSand(drive.sand.rows); washing.follow(drive.wash); litter.follow(seconds, camera.position, by, drive.car.heading, paused); }
    rings.group.visible = doing === 'city' && !front.up; signs.follow(doing === 'city' && !front.up && !menu.holds && !fields.on, seconds, eye.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, light.height);
    lit.step(seconds, light.height, camera); renderer.render(scene, camera);
  };
  const { queue } = (renderer.backend as unknown as { device: GPUDevice }).device;
  /** Milliseconds a frame takes, from frames drawn one straight after another. */
  const measure = async (frames = 60) => {
    draw(); await queue.onSubmittedWorkDone();
    const from = performance.now();
    for (let i = 0; i < frames; i++) { time.value += 1 / 120; draw(); }
    const cpu = (performance.now() - from) / frames;
    await queue.onSubmittedWorkDone();
    return { frame: (performance.now() - from) / frames, cpu };
  };
  upload(renderer);
  loading.next('Town'); stock(await sim.ask<Stock[]>('buildings')); await ownTypes(sim, own.load());
  const source: EconomySource = {
    get_economy_overview: () => sim.ask('get_economy_overview'), get_population_overview: () => sim.ask('get_population_overview'), get_education_overview: () => sim.ask('get_education_overview'), get_schooling_warnings: () => sim.ask('get_schooling_warnings'),
    set_economy_service_funding: (id, funding) => sim.ask('set_economy_service_funding', id, funding), set_economy_policy_value: (id, value) => sim.ask('set_economy_policy_value', id, value),
  };
  const button = element('economy-open'); let close: (() => void) | undefined; button.hidden = false;
  button.addEventListener('click', () => { button.blur(); if (close) close(); else { close = openEconomy(source, () => { close = undefined; button.setAttribute('aria-pressed', 'false'); }); button.setAttribute('aria-pressed', 'true'); } });
  connect({ ask: q => sim.ask(q), order: (what, on) => sim.order(what, on), economy: () => element('economy-open').click() });
  smoke.chimneys.hours = await sim.ask<HomeHours>('get_home_smoke_hours');
  /** The simulation has its own time; the clock's buttons set how fast it goes. */
  const follow = () => {
    if (sim.failed) stop(sim.failed);
    sim.speed(front.up || loading.up ? 0 : clock.speed); worked.day.value = sim.now.day; sim.frame(camera.position.x, camera.position.y, camera.position.z); city.step(camera.position); legend.step(sim.now.day); smoke.step(camera.position, sim.now.day, clock.hour);
    if (sim.count) clock.minutes = (sim.now.day - 1) * 1440 + sim.now.minute;
  };
  scene.visible = false; draw(0); scene.visible = true;
  const drawn = () => queue.onSubmittedWorkDone();
  wake.warm(renderer); await shadows.warm(renderer, drawn);
  const coats = city.coated; scene.add(...coats);
  await worked.warm(() => drawAll(scene, () => renderer.render(scene, camera), drawn, lake.mesh));
  scene.remove(...coats);
  // Keep the worker busy while the models arrive. Draw only when the foreground stands.
  const limit = performance.now() + LONGEST;
  while (!city.whole) {
    if (sim.failed) stop(sim.failed);
    const { x, y, z } = camera.position; sim.frame(x, y, z);
    city.step(camera.position, false, true);
    if (!paused && (city.nearby(over.pivot.x, over.pivot.z) || performance.now() > limit)) break;
    await new Promise(requestAnimationFrame);
  }
  if (!paused) follow();
  city.step(camera.position, true);
  await Promise.all([buildings.settled(), things.settled()]);
  let before = performance.now(), frames = 0, since = before;
  // Keep the CPU at most three frames ahead, one on a phone, where each that waits takes memory. A long queue stalls on the next large upload.
  let pending = 0, ended = 0, took = 0;
  const done = () => { pending = Math.max(pending - 1, 0); };
  const tick = (now: number) => {
    // A phone back from its rest may never answer for the frames it was at.
    if (pending >= (HANDHELD ? 2 : 4)) { if (now - before < 2000) return; pending = 0; } if (upright()) { sim.speed(0); before = now; return; }
    if (pace.half && now - before < 25) return;
    if (HANDHELD) { const plays = !front.up && !loading.up; screenPad?.show(!plays || drive.lists ? undefined : doing === 'ride' ? 'ski' : drive.on ? drive.by : undefined); bar?.show(plays && doing === 'city' && (menu.holds || fields.on), placer.waits || builder.waits); }
    const seconds = Math.min(Math.max(now - before, 0) / 1000, 0.05); before = now;
    // A second of the city at 1x is a minute of its clock.
    const on = front.up || loading.up ? 0 : seconds * clock.speed; follow();
    // Water and plants stand still with a paused city, unless the player rides on through it.
    if (!front.up && (clock.speed || drive.on || doing === 'ride')) time.value += seconds;
    if (front.up || loading.up) { /* Everything of the player's waits. */ } else if (doing === 'ride') { drive.wait(); scooter.advance(seconds, controls()); drive.plants.hull(seconds, scooter, !scooter.airborne); ride.update(seconds, camera); } else if (drive.on) drive.step(seconds, camera); else if (doing === 'drive_on') { drive.wait(); over.step(seconds); ways.ready(over.pivot.x, over.pivot.z); } else if (doing === 'city') { over.step(seconds); builder.update(); marker.update(); if (fields.on) fields.update(); else placer.update(); shaper.step(seconds); planter.step(seconds); zoner.update(); zoned.step(over.pivot.x, over.pivot.z); inspector.update(seconds, over.steered); } else fly.step(seconds);
    wake.step(renderer, seconds); if (!front.up) splash.follow(seconds, drive, weather.pools, camera);
    try { draw(seconds, Math.min(on, seconds)); } catch (e) {
      // Safari may not tell that the card is gone but by refusing to draw.
      if (!/encoder|device|lost/i.test(String(e))) throw e; console.error(e); renderer.setAnimationLoop(null); lost(); return;
    }
    pending++; const sent = performance.now(); void queue.onSubmittedWorkDone().then(() => { done(); if (HANDHELD) took = performance.now() - Math.max(sent, ended); ended = performance.now(); });
    if (HANDHELD && !front.up && !loading.up && pace.told(took, seconds)) size();
    listen(seconds);
    if (++frames && now - since > 500) { element('fps').textContent = `${Math.round((frames * 1000) / (now - since))}`; frames = 0; since = now; }
  };
  if (paused) { // What is drawn reads its values once a browser frame.
    if (!asked.has('ride')) time.value = 12; for (let i = 0; i < 4; i++) { await new Promise(requestAnimationFrame); draw(1); } loading.done(); } else {
    // Prime the close shadows, plants and driving surface before leaving the high view.
    const was = camera.position.clone(), { pivot } = over, { x, z } = ways.road(pivot.x, pivot.z, 300) ?? pivot; ways.ready(x, z);
    camera.position.set(x, world.ground(x, z) + 2, z); fresh = true; draw(0, 0, 40);
    camera.position.copy(was); fresh = true; draw(0); await drawn();
    loading.done(); before = since = performance.now(); renderer.setAnimationLoop(tick);
  }
  Object.assign(window, { game: { low, smoke, signs, work, yard, binned, rings, cover, rock, sound, shadows, setHour: (h: number, all = true) => { clock.hour = h; fresh = all; }, sun: () => light.height, measure, draw, fly, views, camera, scene, renderer, over, builder, shaper, planter, zoner, fields, trees, buildings, menu, world, sim, city, clock, weather, live: follow, scooter, ride, wake, wheel, tape, front, connect, drive, mode, towns, placer, litter, lit } });
}
addEventListener('error', e => { if (loading.up) report(e.message); });
addEventListener('unhandledrejection', e => { if (loading.up) report(e.reason); });
start().catch(report);
