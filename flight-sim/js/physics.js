// Flight model for every plane in fleet.js. Six degrees of freedom, solved 240 times a second.
// Body axes match three.js: +x right wing, +y up, -z out the nose. Units are metres, kilograms, seconds, radians.
(function (root) {
  'use strict';
  const G = 9.81, DEG = Math.PI / 180;
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

  function qrot(q, x, y, z, o) { const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z; o.x = ix * q.w - iw * q.x - iy * q.z + iz * q.y; o.y = iy * q.w - iw * q.y - iz * q.x + ix * q.z; o.z = iz * q.w - iw * q.z - ix * q.y + iy * q.x; return o; }
  const qinv = (q, x, y, z, o) => qrot({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, x, y, z, o);

  function create(env, ac) {
    let M, S, B, C, I, GEAR, HULL;
    function plane(p) { // load one aircraft; springs and dampers are sized from its weight
      ac = p; M = p.m; S = p.S; B = p.span; C = p.c; I = { x: p.I[0], y: p.I[1], z: p.I[2] }; HULL = p.hull; const zm = p.gear[0][1], zn = p.gear[2][1], nose = clamp(zm / (zm - zn), 0.04, 0.3), sag = M > 40000 ? 0.30 : 0.13;
      GEAR = p.gear.map((g, i) => { const w = i < 2 ? (1 - nose) / 2 : nose, k = w * M * G / sag; return { x: g[0], y: -p.cg - sag + (i === 2 ? p.rise : 0), z: g[1], k, c: 1.5 * Math.sqrt(k * M * Math.max(w, 0.12)), steer: i < 2 ? 0 : p.tail ? -1 : 1, max: M * G * 6 }; }); s.ac = p; s.gear = 1; s.gearSet = 1;
    }
    // env.ground(x,z,out) -> height and slope; env.surface(x,z,h) -> {water,snow,forest,runway}
    const s = { p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, w: { x: 0, y: 0, z: 0 }, rpm: 700, power: 0,
      flaps: 0, flapSet: 0, trim: 0, elev: 0, ail: 0, rud: 0, crashed: null, onGround: false, contacts: [0, 0, 0], alpha: 0, beta: 0, ias: 0, tas: 0, g: 1, stall: 0, touch: null, time: 0, dmg: null, events: [], thT: 0.05, thI: 0, gust: { x: 0, y: 0, z: 0 } };
    const inp = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, help: true };
    const wind = { x: 0, z: 0, rough: 0 }, a = {}, t = {}, n = {}, slope = {}; let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;

    function reset(x, z, hdg, opt) {
      opt = opt || {}; const h = env.ground(x, z); s.p = { x, y: opt.alt != null ? opt.alt : h + ac.cg + 0.02, z }; { const sit = opt.speed ? 0 : ac.sit, cy = Math.cos(-hdg / 2), sy = Math.sin(-hdg / 2), cp = Math.cos(sit / 2), sp = Math.sin(sit / 2); s.q = { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp }; if (sit) s.p.y = h + ac.cg * Math.cos(sit) + ac.gear[0][1] * Math.sin(sit) + 0.02; }
      const sp = opt.speed || 0; s.v = { x: Math.sin(hdg) * sp, y: 0, z: -Math.cos(hdg) * sp }; s.w = { x: 0, y: 0, z: 0 }; s.crashed = null; s.touch = null; s.events.length = 0; s.dmg = { wingL: 1, wingR: 1, tail: 1, nose: 1, gear: [1, 1, 1] }; s.wasGround = !sp; s.airTime = sp ? 9 : 0; s.flapSet = s.flaps = 0; s.trim = 0; s.thI = 0; s.thT = sp ? 0.03 : 0; s.power = inp.throttle = sp ? (ac.jet ? 0.55 : 0.7) : 0; s.gear = s.gearSet = sp && ac.retract ? 0 : 1; s.ab = 0; s.mach = 0; s.onGround = !sp; s.rpm = ac.prop ? ac.prop.idle : 0.25; s.elev = s.ail = s.rud = 0; s.stall = 0;
    }
    const attitude = () => { const q = s.q, f = qrot(q, 0, 0, -1, {}), r = qrot(q, 1, 0, 0, {}), u = qrot(q, 0, 1, 0, {}); s.pitch = Math.asin(clamp(f.y, -1, 1)); s.bank = Math.atan2(-r.y, u.y); s.hdg = Math.atan2(f.x, -f.z); if (s.hdg < 0) s.hdg += 2 * Math.PI; };

    function step(dt) {
      if (s.crashed) return; s.time += dt; attitude();
      const h = env.ground(s.p.x, s.p.z, slope), agl = s.p.y - h; s.agl = agl; s.ground = h;
      const rho = 1.225 * Math.pow(Math.max(0.2, 1 - 2.25577e-5 * s.p.y), 4.2559), sig = rho / 1.225;
      // Air: steady wind, lift where it climbs a slope, and gusts that grow near the ground.
      const wk = clamp(agl / 40, 0.25, 1), lift = clamp((wind.x * slope.sx + wind.z * slope.sz) * Math.exp(-Math.max(0, agl) / 700), -7, 7) * clamp(agl / 60, 0, 1);
      const gs = wind.rough * (0.7 + 1.1 * Math.exp(-Math.max(0, agl) / 500)) * clamp(agl / 15, 0.2, 1), k = Math.sqrt(dt) * 1.1; for (const c of ['x', 'y', 'z']) s.gust[c] += -s.gust[c] * dt * 0.7 + rnd() * k * gs * 1.6;
      const wx = wind.x * wk + s.gust.x, wy = lift + s.gust.y, wz = wind.z * wk + s.gust.z;
      qinv(s.q, s.v.x - wx, s.v.y - wy, s.v.z - wz, a);
      const u = -a.z, v = a.x, w = -a.y, V = Math.max(0.5, Math.hypot(u, v, w)), al = Math.atan2(w, Math.max(0.5, u)), be = Math.asin(clamp(v / V, -1, 1)), Q = 0.5 * rho * V * V, p = -s.w.z, q = s.w.x, r = -s.w.y;
      s.alpha = al; s.beta = be; s.tas = V; s.ias = V * Math.sqrt(sig);
      const mach = V / (340.3 * Math.sqrt(Math.max(0.7, 1 - 2.25577e-5 * s.p.y))); s.mach = mach;
      s.flaps += clamp(s.flapSet - s.flaps, -dt * 0.25, dt * 0.25); s.gear += clamp(s.gearSet - s.gear, -dt * 0.22, dt * 0.22);
      const dm = s.dmg, fl = s.flaps, astall = (ac.stall - 2.5 * fl) * DEG, L0 = ac.CL0 + ac.flapL * fl;
      const lin = x => L0 + ac.CLa * x, L0lin = x => clamp(lin(x), -0.6, 1.6), soft = ac.stall > 20 ? 18 : 42, cl = x => { const g = 1 / (1 + Math.exp((Math.abs(x) - astall) * soft)); return g * lin(clamp(x, -0.6, 0.6)) + (1 - g) * 1.0 * Math.sin(2 * x); };
      const h2 = B / (2 * V), c2 = C / (2 * V), dp = clamp(p * B * 0.245 / V, -0.3, 0.3), cR = cl(al + dp) * dm.wingR, cL_ = cl(al - dp) * dm.wingL, over = clamp((Math.abs(al) - astall + 0.03) / 0.10, 0, 1), ge = 1 - 0.45 * Math.exp(-Math.max(0, agl - 1) / (B * 0.41));
      const wave = ac.wave * (mach < 1.08 ? clamp((mach - ac.mdd) / (1.08 - ac.mdd), 0, 1) ** 2 : 1 / Math.pow(mach / 1.08, 1.3)), spoil = s.onGround && inp.brake > 0.5 && ac.jet ? 1 : 0;
      const CL = (cR + cL_) / 2 * (1 - 0.6 * spoil) + 3.9 * q * c2 + 0.43 * s.elev * (C / 1.5 > 1 ? 0.7 : 1), CD = ac.CD0 + wave + ac.K * (CL - 0.1) ** 2 * ge + ac.flapD * fl + (ac.retract ? 0.018 * s.gear : 0) + 0.06 * spoil + 0.05 * (2 - dm.wingL - dm.wingR) + 0.9 * over * Math.sin(al) ** 2 + 0.17 * be * be + 0.06 * over;
      const CY = -0.55 * be + 0.187 * s.rud + 0.21 * r * h2, kd = 1 - 0.75 * over;
      const Clb = -0.089 * be - (ac.fbw ? 0.36 : 0.47) * p * h2 * kd + (0.096 + 0.12 * clamp(CL - 0.3, 0, 1)) * r * h2 + 0.0147 * s.rud - ((cR - lin(al + dp) * dm.wingR) - (cL_ - lin(al - dp) * dm.wingL)) * 0.12 * (ac.fbw ? 0.3 : 1) - (dm.wingR - dm.wingL) * L0lin(al) * 0.30; // a torn wing drops that side
      const cma = ac.fbw ? -0.18 : -0.89, da = 0.178 * (1 - 0.6 * over), Cmb = 0.03 + cma * (al - 0.055) - 12.4 * q * c2 - 0.045 * fl * (ac.fbw ? 0.2 : 1) - 0.30 * over * Math.sign(al);
      const Cnb = 0.08 * be - 0.03 * p * h2 - 0.15 * r * h2 - 0.013 * s.ail * clamp(CL, 0, 1);
      controls(dt, p, q, r, be, al, V, Q, Clb, Cmb, Cnb, da, CL);
      s.gr = (s.gr || 0) * (1 - dt * 1.5) + rnd() * k * gs; const Cl = Clb + da * s.ail + s.gr * 0.016 / Math.max(1, B / 14), Cm = Cmb + 1.28 * s.elev, Cn = Cnb + 0.0657 * s.rud;
      s.stall = clamp((al - astall + 0.075) / 0.05, 0, 1) * (V > 12 && !s.onGround ? 1 : 0);
      // Engines lose power in thin air. Jets spool up slowly; fighters light the afterburner in the last tenth of throttle.
      let thr; const want = inp.throttle * dm.nose;
      if (ac.prop) {
        const e = ac.prop, up = e.blower ? 1 - (1 - sig) * (1 - e.blower) : clamp(1.132 * sig - 0.132, 0, 1); s.power += clamp(want - s.power, -dt * 1.2, dt * 0.8);
        thr = e.P * e.eff * up * Math.pow(s.power, 1.15) / Math.hypot(Math.max(0, u), e.P * e.eff / e.T0) - (1 - s.power) * 0.010 * Q * S * dm.nose + e.T0 * 0.02 * (1 - s.power) * dm.nose; const rp = dm.nose ? e.idle + (e.rpm - e.idle) * clamp(Math.sqrt(s.power) + u / 260 * (1 - s.power), 0, 1.04) : 0; s.rpm += (rp - s.rpm) * dt * 3;
      } else {
        const e = ac.jet, rate = e.spool * (0.35 + s.power); s.power += clamp(want - s.power, -dt * rate * 1.3, dt * rate); s.ab += clamp((e.ab && want > 0.9 && s.power > 0.85 ? (want - 0.9) * 10 : 0) - s.ab, -dt * 3, dt * 1.6);
        const lapse = Math.pow(sig, 0.72) * (1 - 0.32 * Math.min(mach, 0.8) + (e.ab ? 0.55 * Math.max(0, mach - 0.45) : 0)); thr = lapse * (e.T * (0.035 + 0.965 * Math.pow(Math.min(1, e.ab ? s.power / 0.9 : s.power), 1.5)) + (e.ab ? (e.ab - e.T) * s.ab : 0)) * dm.nose; if (spoil && V > 25 && !ac.fbw) thr = -0.28 * e.T * lapse; s.rpm = 0.22 + 0.78 * s.power;
      }
      s.thrust = thr; const Lf = Q * S * CL, Df = Q * S * CD, ca = Math.cos(al), sa = Math.sin(al);
      let Fx = Q * S * CY - Df * Math.sin(be), Fy = Lf * ca + Df * sa, Fz = -(Lf * sa - Df * ca) - thr;
      let Tx = Q * S * C * Cm, Ty = -Q * S * B * Cn, Tz = -Q * S * B * Cl;
      if (ac.prop) { const A = Math.PI * ac.prop.dia ** 2 / 4, wash = thr > 0 ? 0.5 * thr / A : 0; Ty -= 0.0657 * s.rud * wash * S * B * 0.55; Tx += 1.28 * s.elev * wash * S * C * 0.40; Tz -= thr * 0.02 * ac.prop.dia; } // prop wash over the tail
      // Wheels and skis. When parked, the brakes hold by themselves.
      const brk = Math.max(inp.brake, inp.throttle < 0.03 && s.tas < 2.5 ? 1 : 0); let gearN = 0; s.onGround = false;
      for (let i = 0; i < 3; i++) {
        const g = GEAR[i]; s.contacts[i] = 0; if (!s.dmg.gear[i] || s.gear < 0.95) continue; qrot(s.q, g.x, g.y, g.z, t); const X = s.p.x + t.x, Y = s.p.y + t.y, Z = s.p.z + t.z, gh = env.ground(X, Z, n), pen = gh - Y; s.contacts[i] = 0; if (pen <= 0) continue;
        const sf = env.surface(X, Z, gh); if (sf.water) return crash('You landed in the water.');
        qrot(s.q, s.w.y * g.z - s.w.z * g.y, s.w.z * g.x - s.w.x * g.z, s.w.x * g.y - s.w.y * g.x, t); const vx = s.v.x + t.x, vy = s.v.y + t.y, vz = s.v.z + t.z, m = 1 / Math.hypot(n.sx, 1, n.sz), nx = -n.sx * m, ny = m, nz = -n.sz * m, vn = vx * nx + vy * ny + vz * nz;
        if (!s.wasGround && s.airTime > 1.2 && !s.touch) s.touch = { fpm: Math.round(-vn * 196.85), kt: Math.round(s.ias * 1.944), runway: sf.runway, snow: sf.snow };
        if (vn < -(ac.fbw ? 13 : 9.5)) return crash('You hit the ground at ' + Math.round(-vn * 196.85).toLocaleString('en-US') + ' ft per minute.');
        if (vn < -(ac.fbw ? 8 : 5.2)) { s.dmg.gear[i] = 0; s.events.push({ part: 'gear' + i, v: -vn }); continue; } // the leg snaps
        const N = clamp(g.k * pen * m - g.c * vn, 0, g.max); if (N <= 0) continue; s.contacts[i] = N; s.onGround = true; gearN += N;
        const st = g.steer * clamp(s.steer || 0, -1, 1) * 0.9 / (1 + s.tas * s.tas / 130 * (6 / Math.max(6, GEAR[2].z > 0 ? GEAR[2].z : -GEAR[2].z))); qrot(s.q, Math.sin(st), 0, -Math.cos(st), t); let d = t.x * nx + t.y * ny + t.z * nz, fx = t.x - nx * d, fy = t.y - ny * d, fz = t.z - nz * d; d = 1 / Math.hypot(fx, fy, fz); fx *= d; fy *= d; fz *= d;
        const sx = fy * nz - fz * ny, sy = fz * nx - fx * nz, sz = fx * ny - fy * nx, vf = vx * fx + vy * fy + vz * fz, vs = vx * sx + vy * sy + vz * sz;
        const roll = (sf.snow ? 0.050 : sf.runway ? 0.022 : 0.06) + (g.steer ? 0 : brk * (sf.snow ? 0.6 : 1) * (M > 40000 ? 0.17 : ac.jet ? 0.26 : 0.38)), side = sf.snow ? 0.5 : 0.75, Ff = -N * roll * Math.tanh(vf / 0.35), Fs = -N * side * Math.tanh(vs / 0.6);
        const wX = nx * N + fx * Ff + sx * Fs, wY = ny * N + fy * Ff + sy * Fs, wZ = nz * N + fz * Ff + sz * Fs; qinv(s.q, wX, wY, wZ, t); Fx += t.x; Fy += t.y; Fz += t.z; Tx += g.y * t.z - g.z * t.y; Ty += g.z * t.x - g.x * t.z; Tz += g.x * t.y - g.y * t.x;
      }
      if (s.onGround) { s.airTime = 0; } else { s.airTime = (s.airTime || 0) + dt; if (s.airTime > 1.2) s.touch = null; } s.wasGround = s.onGround;
      if (agl < 9 + ac.cg + B * 0.5) { // wing tips, tail, nose and belly can hit, scrape, bend or break
        s.scrape = 0;
        for (const b of HULL) {
          if ((b.part === 'wingL' || b.part === 'wingR') && s.dmg[b.part] < 1) continue;
          qrot(s.q, b.x, b.y, b.z, t); const X = s.p.x + t.x, Y = s.p.y + t.y, Z = s.p.z + t.z, pen = env.ground(X, Z, n) - Y; if (pen <= 0) continue;
          const sf = env.surface(X, Z, h); if (sf.water) return crash('You hit the water.');
          qrot(s.q, s.w.y * b.z - s.w.z * b.y, s.w.z * b.x - s.w.x * b.z, s.w.x * b.y - s.w.y * b.x, t); const vx = s.v.x + t.x, vy = s.v.y + t.y, vz = s.v.z + t.z, m = 1 / Math.hypot(n.sx, 1, n.sz), nx = -n.sx * m, ny = m, nz = -n.sz * m, vn = vx * nx + vy * ny + vz * nz;
          if (-vn > b.tough || pen > (B > 40 ? 2.5 : 1.1)) { if (b.part.startsWith('wing') && -vn < 14) { s.dmg[b.part] = 0.5; s.events.push({ part: b.part, v: Math.max(2, -vn) }); s.w.y += (b.x < 0 ? 0.3 : -0.3); continue; } return crash(V > 35 ? 'You flew into the mountain.' : b.part === 'tail' ? 'The tail hit the ground.' : 'The plane tipped into the ground.'); }
          const N = clamp(M * (60 * pen - 7.6 * vn), 0, M * 100), tx = vx - nx * vn, ty = vy - ny * vn, tz = vz - nz * vn, vt = Math.hypot(tx, ty, tz), f = -N * (sf.snow ? 0.28 : 0.42) * Math.tanh(vt / 0.5) / Math.max(vt, 1e-3); s.scrape = Math.max(s.scrape, vt); s.onGround = true;
          if (b.part === 'nose' && s.dmg.nose && ac.prop && s.rpm > 300) { s.dmg.nose = 0; s.events.push({ part: 'prop', v: 6 }); }
          qinv(s.q, nx * N + tx * f, ny * N + ty * f, nz * N + tz * f, t); Fx += t.x; Fy += t.y; Fz += t.z; Tx += b.y * t.z - b.z * t.y; Ty += b.z * t.x - b.x * t.z; Tz += b.x * t.y - b.y * t.x;
        }
        if (!s.onGround && agl < 8 + ac.cg && V > 12 && env.surface(s.p.x, s.p.z, h).forest) return crash('You hit the trees.');
      }
      s.g = Fy / (M * G); qrot(s.q, Fx, Fy, Fz, t);
      s.v.x += t.x / M * dt; s.v.y += (t.y / M - G) * dt; s.v.z += t.z / M * dt; s.p.x += s.v.x * dt; s.p.y += s.v.y * dt; s.p.z += s.v.z * dt;
      const W = s.w; W.x += (Tx - (I.z - I.y) * W.y * W.z) / I.x * dt; W.y += (Ty - (I.x - I.z) * W.z * W.x) / I.y * dt; W.z += (Tz - (I.y - I.x) * W.x * W.y) / I.z * dt; W.x = clamp(W.x, -6, 6); W.y = clamp(W.y, -6, 6); W.z = clamp(W.z, -6, 6);
      const o = s.q, hx = W.x * dt / 2, hy = W.y * dt / 2, hz = W.z * dt / 2, X = o.x + o.w * hx + o.y * hz - o.z * hy, Y = o.y + o.w * hy + o.z * hx - o.x * hz, Z = o.z + o.w * hz + o.x * hy - o.y * hx, Wq = o.w - o.x * hx - o.y * hy - o.z * hz, l = 1 / Math.hypot(X, Y, Z, Wq); o.x = X * l; o.y = Y * l; o.z = Z * l; o.w = Wq * l;
    }
    const crash = why => { s.crashed = why; s.stall = 0; s.events.push({ part: 'all', v: Math.hypot(s.v.x, s.v.y, s.v.z) }); };

    // Controls. Flight help works out how much elevator, aileron and rudder it takes to hold what you ask for,
    // from the same air forces as above, so it runs out of authority when the real plane would.
    function controls(dt, p, q, r, be, al, V, Q, Clb, Cmb, Cnb, da, CL) {
      let e, l, y; const auto = inp.help || ac.fbw, slow = s.onGround && s.ias < ac.vs * 0.36; s.steer = clamp(inp.yaw + (inp.help || s.tas < 12 ? inp.roll : 0), -1, 1);
      const hold = (rate, want, I_, per) => clamp((want - rate) * 6, -9, 9) * I_ / Math.max(1, Q * S * per);
      if (auto && !slow) {
        const cb = Math.cos(s.bank), sb = Math.sin(s.bank), tq = G * Math.abs(sb) * Math.abs(Math.tan(clamp(s.bank, -1.35, 1.35))) / V, rmax = ac.pitch * DEG, amax = ac.amax * DEG; let qw;
        if (inp.help) {
          if (Math.abs(inp.pitch) > 0.02) s.thT = clamp(s.thT + inp.pitch * dt * rmax, s.pitch - 0.2, s.pitch + 0.2); s.thT = clamp(s.thT, -1.0, 1.0); if (al > amax) s.thT = Math.min(s.thT, s.pitch - (al - amax) * 1.5);
          // Close to stalling, help only lets the plane climb as steeply as its speed allows. Left free near the ground so you can flare.
          let aim = s.thT; if (!s.onGround && s.agl > ac.cg + 5) aim = Math.min(aim, al + clamp((s.ias * 1.944 / ac.vs * Math.sqrt(Math.max(cb, 0.3)) - 1.28) * 0.6, 0.05 - 0.25 * clamp((s.agl - ac.cg - 20) / 80, 0, 1), 1.2));
          if (s.onGround && inp.pitch <= 0.02) s.thT = ac.tail && s.ias > ac.vs * 0.45 ? s.thT + clamp(0.03 - s.thT, -dt * 0.12, dt * 0.12) : s.pitch; if (s.onGround || !(s.thE < s.thT)) s.thE = s.thT; s.thE = aim < s.thT || s.thE < s.thT ? s.thE + clamp(aim - s.thE, -dt * 0.4, dt * 0.15) : s.thT; qw = clamp((s.thE - s.pitch) * 2.4, -rmax, rmax) / Math.max(0.35, Math.abs(cb)) + tq * (cb > 0 ? 1 : 0);
        } else { qw = inp.pitch * rmax + (Math.abs(inp.pitch) < 0.03 ? G * cb * Math.cos(s.pitch) / V * 0 + tq : 0); s.thT = s.pitch; }
        const gl = (ac.gmax - 0.2) * G / V; qw = clamp(qw, -gl * 0.5, gl); if (al > amax) qw = Math.min(qw, (amax - al) * 4); if (al < -0.12) qw = Math.max(qw, (-0.12 - al) * 4);
        e = hold(q, qw, I.x, C) - Cmb; e /= 1.28; const rm = ac.roll * DEG; // a steep bank needs spare speed: help holds it back when slow
        const tip = Math.max(0.42, Math.acos(Math.min(1, 1 / Math.max(1, (s.ias * 1.944 / ac.vs / 1.22) ** 2))));
        const pw = s.onGround ? -s.bank * 2 : inp.help ? clamp((inp.roll * Math.min(ac.bank * DEG, tip) - s.bank) * 2, -rm, rm) : inp.roll * rm; l = (hold(p, pw, I.z, B) - Clb) / Math.max(0.05, da);
        const turn = s.onGround ? 0 : G * sb * Math.cos(s.pitch) / V, trk = s.onGround && inp.help ? s.steer * 0.16 : turn; y = (hold(r, trk + inp.yaw * 0.12 + (s.onGround ? 0 : be * 1.2), I.y, B) - Cnb) / 0.0657;
        if (s.onGround && ac.tail && !(inp.pitch > 0.02) && s.ias < ac.vs * 0.5) e = 0.25;
      } else { e = inp.pitch * 0.40 / (1 + Q / (ac.id === 'p51' ? 9000 : 14000)) + s.trim + (slow ? 0.05 : 0); l = inp.roll * 0.6; y = inp.yaw * 0.6 + (s.onGround ? inp.roll * 0.3 : 0); s.thT = s.pitch; }
      const m = dt * (ac.fbw ? 9 : 5); s.elev += clamp(clamp(e, -0.45, 0.45) - s.elev, -m, m); s.ail += clamp(clamp(l, -0.7, 0.7) - s.ail, -m, m); s.rud += clamp(clamp(y, -0.6, 0.6) - s.rud, -m, m);
    }
    plane(ac || root.Fleet.LIST[0]);
    attitude(); return { s, inp, wind, reset, step, attitude, plane, gearPos: () => GEAR };
  }
  // Wreck: every broken part is its own tumbling box that bounces, slides and settles on the real ground.
  function wreck(env) {
    const parts = [];
    return { parts,
      add(o) { parts.push(Object.assign({ w: { x: 0, y: 0, z: 0 }, rest: 0, hit: 0 }, o)); },
      step(dt) {
        for (const b of parts) {
          if (b.rest > 1.2) continue; b.hit = 0; b.v.y -= G * dt; const sp = Math.hypot(b.v.x, b.v.y, b.v.z), dr = Math.exp(-dt * b.drag * sp); b.v.x *= dr; b.v.y *= dr; b.v.z *= dr;
          b.p.x += b.v.x * dt; b.p.y += b.v.y * dt; b.p.z += b.v.z * dt; const e = b.half, I2 = (e[0] * e[0] + e[1] * e[1] + e[2] * e[2]) / 1.5, sl = {}, o = {}; let deep = 0, touching = false;
          for (let c = 0; c < 8; c++) {
            qrot(b.q, c & 1 ? e[0] : -e[0], c & 2 ? e[1] : -e[1], c & 4 ? e[2] : -e[2], o); const X = b.p.x + o.x, Z = b.p.z + o.z, pen = env.ground(X, Z, sl) - (b.p.y + o.y); if (pen <= 0) continue; touching = true; if (pen > deep) deep = pen;
            const m = 1 / Math.hypot(sl.sx, 1, sl.sz), nx = -sl.sx * m, ny = m, nz = -sl.sz * m, vx = b.v.x + b.w.y * o.z - b.w.z * o.y, vy = b.v.y + b.w.z * o.x - b.w.x * o.z, vz = b.v.z + b.w.x * o.y - b.w.y * o.x, vn = vx * nx + vy * ny + vz * nz; if (vn >= 0) continue;
            const cx = o.y * nz - o.z * ny, cy = o.z * nx - o.x * nz, cz = o.x * ny - o.y * nx, j = -(1 + (vn < -2 ? 0.28 : 0)) * vn / (1 + (cx * cx + cy * cy + cz * cz) / I2) * 0.5, tx = vx - nx * vn, ty = vy - ny * vn, tz = vz - nz * vn, vt = Math.hypot(tx, ty, tz) || 1, f = Math.min(vt * 0.3, j * b.mu) / vt, Jx = nx * j - tx * f, Jy = ny * j - ty * f, Jz = nz * j - tz * f;
            b.v.x += Jx; b.v.y += Jy; b.v.z += Jz; b.w.x += (o.y * Jz - o.z * Jy) / I2; b.w.y += (o.z * Jx - o.x * Jz) / I2; b.w.z += (o.x * Jy - o.y * Jx) / I2; b.hit = Math.max(b.hit, -vn);
          }
          b.p.y += deep * 0.4; if (touching) { const k = Math.exp(-dt * 1.6); b.w.x *= k; b.w.y *= k; b.w.z *= k; }
          const lim = 18, wl = Math.hypot(b.w.x, b.w.y, b.w.z); if (wl > lim) { b.w.x *= lim / wl; b.w.y *= lim / wl; b.w.z *= lim / wl; }
          const q = b.q, hx = b.w.x * dt / 2, hy = b.w.y * dt / 2, hz = b.w.z * dt / 2, X = q.x + hx * q.w + hy * q.z - hz * q.y, Y = q.y + hy * q.w + hz * q.x - hx * q.z, Z = q.z + hz * q.w + hx * q.y - hy * q.x, W = q.w - hx * q.x - hy * q.y - hz * q.z, l = 1 / Math.hypot(X, Y, Z, W); q.x = X * l; q.y = Y * l; q.z = Z * l; q.w = W * l;
          b.rest = touching && Math.hypot(b.v.x, b.v.y, b.v.z) < 0.35 && wl < 0.4 ? b.rest + dt : 0;
        }
      } };
  }
  root.Flight = { wreck, create, qrot };
})(typeof self !== 'undefined' ? self : globalThis);
