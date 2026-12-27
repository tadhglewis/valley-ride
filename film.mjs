// Films Valley Ride's cover frames and screenshots. Run in the fork's folder: node <path>/film.mjs <outDir>
// The horse is ridden through the player's own input with the game's own camera, stepped 1/60 s at a time, so the
// clip is smooth however slow the machine is. Writes cover/00001.jpg... (30 fps) and shot-*.png, and checks.json.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const out = path.resolve(process.argv[2] ?? 'build/film');
const dry = process.env.DRY === '1';
fs.mkdirSync(path.join(out, 'cover'), { recursive: true });
let page, close;
if (process.env.HARNESS) ({ page, close } = await (await import(process.env.HARNESS)).default());
else {
  const { startValley } = await import(pathToFileURL(path.join(process.cwd(), 'scripts/lib/vharness.mjs')).href);
  const h = await startValley({ width: 1600, height: 900, query: 'capture=1&accum=4&quality=high&nostar=1' });
  page = h.page; close = async () => { h.assertClean(); await h.teardown(0); };
}
await page.evaluate(({ dry }) => {
  const v = window.__valley, { ride, engine, input, game } = v, route = v.ROUTE;
  engine.manual = true;
  // only a kept frame needs the full 4-render picture: the steps before it draw once, or (in a pre-roll) not at all
  const accum = engine.accum, full = engine.stepOnce.bind(engine);
  const blind = (dt) => { engine.time += dt; for (const u of engine.updaters) u(dt, engine.time); engine.frame++; };
  if (dry) engine.stepOnce = (dt) => { engine.time += dt; for (const u of engine.updaters) u(dt, engine.time); engine.frame++; };
  const steer = (sprint) => {
    const p = ride.pos; let best = Infinity, bi = 0, bu = 0;
    for (let i = 0; i + 1 < route.length; i++) {
      const [ax, az] = route[i], [bx, bz] = route[i + 1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
      const u = Math.max(0, Math.min(L, (p.x - ax) * tx + (p.z - az) * tz)), d = Math.hypot(ax + tx * u - p.x, az + tz * u - p.z);
      if (d < best) { best = d; bi = i; bu = u; }
    }
    let i = bi, u = bu + 22;
    for (; i + 1 < route.length; i++) {
      const L = Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]);
      if (u <= L || i + 2 >= route.length) { u = Math.min(u, L); break; }
      u -= L;
    }
    const [ax, az] = route[i], [bx, bz] = route[i + 1], L = Math.hypot(bx - ax, bz - az);
    let dh = Math.atan2(ax + (bx - ax) * u / L - p.x, az + (bz - az) * u / L - p.z) - ride.horse.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const fw = new v.THREE.Vector3(Math.sin(ride.horse.heading), 0, Math.cos(ride.horse.heading));
    return { moveY: 1, sprint, moveX: Math.max(-1, Math.min(1, -dh * 2.2)), jump: !ride.jump && !!ride.logAhead(fw) };
  };
  window.__film = {
    place(i, back, hour, view) {
      const a = route[i], b = route[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = back / L;
      ride.place(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(b[0] - a[0], b[1] - a[1]));
      ride.endFocus = null; ride.setView(view ?? 'cinematic'); ride.cine.yaw = 0;
      if (hour != null) { game.pickTime(); v.tod.setHour(hour); }
    },
    async step(n, sprint, blindN = 0) {
      const gpu = dry ? null : engine.renderer.backend.device;
      for (let i = 0; i < n; i++) {
        if (gpu && i % 10 === 9) await gpu.queue.onSubmittedWorkDone();
        input.scripted = { t: 1, intent: game.state === 'finish' ? {} : steer(sprint) }; 
        if (dry || i < blindN) (dry ? engine.stepOnce : blind)(1 / 60);
        else { engine.accum = i === n - 1 ? accum : 1; full(1 / 60); } }
      if (gpu) await gpu.queue.onSubmittedWorkDone();
      return { x: +ride.pos.x.toFixed(1), z: +ride.pos.z.toFixed(1), speed: +ride.horse.speed.toFixed(1), jump: !!ride.jump, next: game.next, state: game.state, ended: game.ended, hour: +v.tod.hour.toFixed(2) };
    },
  };
}, { dry });
const place = (...a) => page.evaluate((a) => window.__film.place(...a), a);
const step = (n, sprint = true, blind = process.env.PREROLL === 'draw' ? 0 : Math.max(0, n - 40)) => page.evaluate(([n, s, b]) => window.__film.step(n, s, b), [n, sprint, blind]);
// ONLY=log,night films just those (the frame numbers stay the same)
const only = process.env.ONLY?.split(','), want = (n) => !only || only.includes(n);
const snap = async (file, o) => { if (!dry) await page.screenshot({ path: path.join(out, file), ...o }); };
await page.waitForTimeout(3000); // the loading screen's fade
const log = [];
// [name, route leg, metres along it, hour, pre-roll seconds, filmed seconds, seconds at which to keep a screenshot]
const SHOTS = [
  ['sunrise', 5, 15, 7.8, 5, 3, [0.5, 1.5]],
  ['log', 1, 50, 16.95, 5, 3, [1.9, 2.1, 2.3]],
  ['meadow', 7, 20, 17.2, 5, 2.5, [1.2]],
];
let f = 0;
for (const [name, leg, along, hour, pre, secs, keep] of SHOTS) {
  if (!want(name)) { f += secs * 30; continue; }
  await place(leg, along, hour);
  await step(pre * 60);
  for (let i = 0; i < secs * 30; i++) {
    const s = await step(2); f++;
    if (i % 15 === 0) { log.push({ name, t: i / 30, ...s }); console.log(name, i / 30, JSON.stringify(s)); }
    await snap(`cover/${String(f).padStart(5, '0')}.jpg`, { type: 'jpeg', quality: 95 });
    for (const k of keep) if (Math.round(k * 30) === i) await snap(`shot-${name}-${k}.png`);
  }
}
for (const [name, leg, along, hour, view] of [['night', 0, 55, 21, 'cinematic'], ['morning', 5, 20, 7.8, 'cinematic'], ['noon-first-person', 2, 30, 12.3, 'first']]) {
  if (!want(name)) continue;
  await place(leg, along, hour, view);
  console.log(name, JSON.stringify(await step(420)));
  await snap(`shot-${name}.png`);
}
let s, n = 0;
if (want('summit')) {
// the summit, to the end of the ride
await place(10, 0, 17.42);
do { s = await step(30, false, 30); n++; } while (!s.ended && n < 160);
console.log('summit', n / 2, JSON.stringify(s));
await step(240, false);
await snap('shot-summit.png');
}
fs.writeFileSync(path.join(out, only ? `checks-${only.join('-')}.json` : 'checks.json'), JSON.stringify({ frames: f, log, end: s }, null, 1));
await close();
