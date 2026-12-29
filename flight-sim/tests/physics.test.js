// Flies the plane with no graphics and checks it behaves like a real light plane. Run: node --test tests/
const test = require('node:test'), assert = require('node:assert'); require('../js/fleet.js'); require('../js/physics.js');
const flat = (snow, hill) => ({ ground: (x, z, o) => { if (o) { o.sx = 0; o.sz = 0; } return hill ? hill(x, z) : 0; }, surface: () => ({ water: false, snow, forest: false, runway: true }) });
const KT = 1.94384, FPM = 196.85; const run = (f, sec, cb) => { for (let i = 0; i < sec * 240; i++) { if (cb && cb(f.s, i / 240) === false) return; f.step(1 / 240); } };
const air = (o = {}) => { const f = Flight.create(flat(false)); f.reset(0, 0, 0, { alt: o.alt || 1000, speed: o.speed || 60 }); f.inp.throttle = f.s.power = o.thr ?? 0.7; return f; };

test('sits still on its wheels', () => { const f = Flight.create(flat(false)); f.reset(0, 0, 0); run(f, 6); assert(!f.s.crashed, f.s.crashed); assert(Math.hypot(f.s.v.x, f.s.v.y, f.s.v.z) < 0.6, JSON.stringify(f.s.v)); assert(Math.abs(f.s.pitch) < 0.08); });
for (const snow of [false, true]) test('takes off in a real distance, snow=' + snow, () => {
  const f = Flight.create(flat(snow)); f.reset(0, 0, 0); f.inp.throttle = 1; f.s.flapSet = 0.33; let off = null; run(f, 60, s => { f.inp.pitch = s.ias > 27 && s.pitch < 0.13 ? 0.6 : 0; if (!off && s.airTime > 1) { off = { d: -s.p.z, kt: s.ias * KT }; return false; } });
  console.log('  takeoff', off); assert(off && !f.s.crashed, f.s.crashed); assert(off.d > 120 && off.d < 650, off.d); assert(off.kt > 45 && off.kt < 80); assert(Math.abs(f.s.p.x) < 14, 'drift ' + f.s.p.x);
});
test('cruise speed and climb rate are realistic', () => {
  const f = air({ thr: 1 }); run(f, 150, s => { const e = 1000 - s.p.y; f.inp.pitch = Math.max(-1, Math.min(1, e * 0.004 - s.v.y * 0.05)); }); const kt = f.s.tas * KT; console.log('  top speed kt', kt | 0, 'alt', f.s.p.y | 0); assert(kt > 118 && kt < 160); assert(Math.abs(f.s.p.y - 1000) < 40);
  const c = air({ thr: 1, alt: 300, speed: 42 }); let y0; run(c, 60, (s, t) => { c.inp.pitch = Math.max(-1, Math.min(1, (0.06 + (s.ias - 40) * 0.025 - s.pitch) * 6)); if (t > 20 && !y0) y0 = [s.p.y, t]; }); const fpm = (c.s.p.y - y0[0]) / (60 - y0[1]) * FPM; console.log('  climb fpm', fpm | 0, 'at kt', c.s.ias * KT | 0); assert(fpm > 700 && fpm < 1700);
});
test('can climb over the big peak but runs out of air', () => { const f = air({ thr: 1, alt: 5000, speed: 55 }); let y0; run(f, 90, (s, t) => { f.inp.pitch = Math.max(-1, Math.min(1, (0.06 + (s.ias - 40) * 0.025 - s.pitch) * 6)); if (t > 30 && !y0) y0 = s.p.y; }); const fpm = (f.s.p.y - y0) / 60 * FPM; console.log('  climb at 5000 m fpm', fpm | 0); assert(fpm > 20 && fpm < 600); });
test('stalls when slow without help, and recovers', () => {
  const f = air({ thr: 0, speed: 45 }); f.inp.help = false; let vs = null; run(f, 40, s => { f.inp.pitch = Math.min(1, 0.15 + s.time * 0.05); if (vs == null && s.alpha > 0.28) { vs = s.ias * KT; return false; } }); console.log('  stall kt', vs); assert(vs > 38 && vs < 64);
  f.inp.throttle = 1; f.inp.pitch = -0.4; run(f, 3); f.inp.pitch = 0; f.inp.help = true; f.s.thT = 0; run(f, 12); assert(!f.s.crashed); assert(f.s.alpha < 0.2 && f.s.ias * KT > 70, f.s.ias * KT);
});
test('help: hands off flies straight, stick banks and turns, letting go levels', () => {
  const f = air(); run(f, 30); assert(Math.abs(f.s.bank) < 0.03 && Math.abs(f.s.pitch) < 0.25, f.s.bank + ' ' + f.s.pitch); f.inp.roll = 0.5; const h = f.s.hdg; run(f, 10); console.log('  bank', f.s.bank * 57.3 | 0, 'turned', (f.s.hdg - h + 6.283) % 6.283 * 57.3 | 0, 'beta', (f.s.beta * 57.3).toFixed(1)); assert(f.s.bank > 0.4 && f.s.bank < 0.7); assert(((f.s.hdg - h + 6.283) % 6.283) > 0.4, 'turns right'); assert(Math.abs(f.s.beta) < 0.09); f.inp.roll = 0; run(f, 6); assert(Math.abs(f.s.bank) < 0.06);
});
test('no help: stable on its own', () => { const f = air({ thr: 0.6 }); f.inp.help = false; run(f, 25); assert(!f.s.crashed); assert(Math.abs(f.s.bank) < 0.9, f.s.bank); assert(Math.abs(f.s.pitch) < 0.5, f.s.pitch); });
test('a normal landing works and reports how hard it was', () => {
  const f = air({ alt: 60, speed: 38, thr: 0.3 }); f.s.flapSet = f.s.flaps = 1; let hit = null; run(f, 60, s => { const a = s.agl - 1.4, want = a > 9 ? -2.7 : -0.5 - a * 0.2; f.inp.throttle = a > 9 ? Math.max(0, Math.min(1, 0.36 + (35 - s.ias) * 0.07)) : 0; f.inp.pitch = Math.max(-1, Math.min(1, (want - s.v.y) / s.tas * 9 - s.w.x * 2.5)); if (s.touch && !hit) hit = s.touch; f.inp.brake = hit ? 1 : 0; if (hit) f.inp.pitch = 0; }); console.log('  touchdown', hit, 'end kt', f.s.tas * KT | 0); assert(!f.s.crashed, f.s.crashed); assert(hit && hit.fpm < 500); assert(f.s.tas < 1.5);
});
test('diving into the ground is a crash', () => { const f = air({ alt: 300 }); f.inp.pitch = -1; run(f, 40); assert(f.s.crashed); });
test('rough air shakes the plane but does not break it', () => { const f = air(); f.wind.x = 9; f.wind.rough = 1.6; let m = 0; run(f, 60, s => { m = Math.max(m, Math.abs(s.bank)); }); assert(!f.s.crashed); assert(m > 0.01 && m < 0.6, m); });

test('damage: a hard landing snaps the gear, the plane slides to a stop on its belly', () => {
  const f = air({ alt: 3, speed: 32, thr: 0 }); f.s.v.y = -7.5; run(f, 40, s => { f.inp.pitch = 0.2; }); const e = f.s.events.map(x => x.part); console.log('  broke', e.join(',')); assert(e.some(x => x.startsWith('gear')) || f.s.crashed); assert(f.s.crashed || f.s.tas < 3, f.s.tas);
});
test('damage: losing half a wing makes the plane roll that way', () => { const f = air(); f.inp.help = false; f.s.dmg.wingR = 0.5; run(f, 1.0); console.log('  bank after 1 s', f.s.bank * 57.3 | 0); assert(f.s.bank > 0.25); });
test('a wing tip strike tears the wing instead of ending the flight', () => { const f = air({ alt: 5.2, speed: 34, thr: 0.4 }); f.inp.help = false; const a = 0.72; f.s.q = { x: 0, y: 0, z: -Math.sin(a / 2), w: Math.cos(a / 2) }; f.s.v.y = -3; run(f, 6); const e = f.s.events.map(x => x.part); console.log('  events', e.join(',')); assert(e.includes('wingR')); });
test('wreck parts tumble, then come to rest on the ground', () => { const env = flat(true), w = Flight.wreck(env); for (let i = 0; i < 8; i++) w.add({ p: { x: 0, y: 3, z: 0 }, v: { x: i * 3 - 9, y: 4, z: -30 }, q: { x: 0, y: 0, z: 0, w: 1 }, w: { x: i, y: 2, z: -i }, half: [2, 0.2, 0.7], drag: 0.012, mu: 0.6 }); for (let i = 0; i < 25 * 120; i++) w.step(1 / 120); for (const b of w.parts) { assert(Number.isFinite(b.p.x + b.p.y + b.p.z)); assert(b.rest > 0.5, 'still moving ' + JSON.stringify(b.v)); assert(b.p.y > 0 && b.p.y < 2.5, b.p.y); } });

for (const ac of Fleet.LIST) test(ac.name + ': takes off, climbs, turns and lands near its real numbers', () => {
  const f = Flight.create(flat(false), ac), kts = s => s.ias * KT; f.reset(0, 0, 0); run(f, 5); assert(!f.s.crashed, 'parked: ' + f.s.crashed); assert(f.s.tas < 0.8 && Math.abs(f.s.bank) < 0.03, 'parked still ' + f.s.tas);
  f.inp.throttle = 1; f.s.flapSet = 0.4; let off = null; run(f, 90, s => { f.inp.pitch = kts(s) > ac.vr && s.pitch < 0.15 ? 0.5 : 0; if (!off && s.airTime > 1) { off = { m: -s.p.z | 0, kt: kts(s) | 0, side: s.p.x.toFixed(1) }; return false; } });
  assert(off && !f.s.crashed, 'no takeoff ' + f.s.crashed + ' ' + kts(f.s)); assert(off.m < (ac.m > 40000 ? 2300 : ac.jet ? 1300 : 700), 'takeoff run ' + off.m); assert(Math.abs(off.side) < 15, 'drift ' + off.side);
  f.s.gearSet = ac.retract ? 0 : 1; run(f, 25, s => { if (kts(s) > ac.vr * 1.15) f.s.flapSet = 0; f.inp.pitch = Math.max(-1, Math.min(1, (0.12 - s.pitch) * 6)); }); const up = f.s.p.y; assert(!f.s.crashed && up > 60, 'climb ' + up);
  f.reset(0, 0, 0, { alt: 3000, speed: ac.cruise / KT * 0.9 }); f.inp.throttle = ac.jet ? 0.88 : 1; run(f, 120, s => { f.inp.pitch = Math.max(-1, Math.min(1, (3000 - s.p.y) * 0.003 - s.v.y * 0.03)); }); const top = f.s.tas * KT; assert(!f.s.crashed); assert(top > ac.cruise * 0.85 && top < ac.cruise * 1.45, 'speed ' + top);
  const h = f.s.hdg; f.inp.pitch = 0; f.inp.roll = 0.6; run(f, 8); const bk = f.s.bank * 57.3; assert(bk > 12 && bk < 60, 'bank ' + bk); assert(((f.s.hdg - h + 6.283) % 6.283) < 3.1 && ((f.s.hdg - h + 6.283) % 6.283) > 0.02, 'turn'); f.inp.roll = 0; run(f, 8); assert(Math.abs(f.s.bank) < 0.08);
  const vr = ac.vref / KT; f.reset(0, 0, 0, { alt: 200 + ac.cg, speed: vr * 1.05 }); f.s.gearSet = f.s.gear = 1; f.s.flapSet = f.s.flaps = 1; f.inp.throttle = f.s.power = 0.35; let hit = null, z0 = 0; f.s.thT = 0.05;
  run(f, 120, s => { const a = s.agl - ac.cg, fl = ac.m > 40000 ? 16 : 9, want = a > fl ? -3.2 : -0.6 - a * (ac.m > 40000 ? 0.12 : 0.2); f.inp.throttle = !hit && a > fl * 0.6 ? Math.max(0, Math.min(ac.jet ? 0.88 : 1, 0.42 + (vr - s.ias) * 0.09 - s.v.y * 0.02)) : 0; f.inp.pitch = hit ? 0 : Math.max(-1, Math.min(1, ((want - s.v.y) / s.tas * 1.1 - s.w.x * 0.35) / (ac.pitch / 57.3) * 2.2)); if (s.touch && !hit) { hit = s.touch; z0 = s.p.z; } f.inp.brake = hit ? 1 : 0; });
  console.log(' ', ac.name, '| off', off.m + ' m @' + off.kt + ' kt | climb', up | 0, '| top', top | 0, '| bank', bk | 0, '| land', hit && hit.fpm + ' fpm @' + hit.kt, 'stop', (z0 - f.s.p.z) | 0, 'm'); assert(!f.s.crashed, 'landing: ' + f.s.crashed); assert(hit, 'touch'); assert(f.s.tas < 3, 'stops ' + f.s.tas);
});
test('fighters loop with help off', () => { for (const id of ['f35', 'f16', 'p51']) { const f = Flight.create(flat(false), Fleet.get(id)); f.reset(0, 0, 0, { alt: 4000, speed: 190 }); f.inp.help = false; f.inp.throttle = 1; let g = 0, inv = false; run(f, 25, s => { f.inp.pitch = 0.9; g = Math.max(g, s.g); if (s.bank && Math.abs(s.bank) > 2.8) inv = true; }); console.log('  loop', id, 'max g', g.toFixed(1), 'upside down', inv); assert(inv); assert(g < 11.5 && g > 3); } });
