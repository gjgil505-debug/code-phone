// World: procedural Alaska. Rivers carve the mountains, glaciers widen the valleys,
// then four airstrips are placed on the flattest ground. Runs in a worker or in Node.
// Everything comes from one seed, so the same seed always gives the same mountains.
(function (root) {
  'use strict';
  const SIZE = 98304;          // metres across the base map (it mirrors forever past the edge)
  const N = 2048;              // samples across the final map
  const CELL = SIZE / N;       // 48 m

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  function makeNoise(seed) {
    const r = rng(seed), P = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) P[i] = r() * 2 - 1;
    const noise = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
      fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
      const a = P[y0 | x0], b = P[y0 | x1], c = P[y1 | x0], d = P[y1 | x1];
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const fbm = (x, y, o) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * noise(x, y); const t = x * 1.6 - y * 1.2 + 17.3; y = x * 1.2 + y * 1.6 - 9.1; x = t; a *= 0.5; } return s; };
    const ridge = (x, y, o) => { let s = 0, a = 0.5, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(noise(x, y)); n *= n * w; w = clamp(n * 1.6, 0, 1); s += a * n; const t = x * 1.6 - y * 1.2 + 5.7; y = x * 1.2 + y * 1.6 + 3.3; x = t; a *= 0.5; } return s; };
    return { noise, fbm, ridge };
  }

  // Cubic B-spline resample: the same curve a Catmull-Clark subdivision surface settles to.
  function resample(src, n, m) {
    const out = new Float32Array(m * m), tmp = new Float32Array(m * n), k = n / m;
    const W = new Float32Array(m * 4), I = new Int32Array(m * 4);
    for (let i = 0; i < m; i++) {
      const u = (i + 0.5) * k - 0.5, b = Math.floor(u), f = u - b, g = 1 - f;
      W.set([g * g * g / 6, (4 - 6 * f * f + 3 * f * f * f) / 6, (4 - 6 * g * g + 3 * g * g * g) / 6, f * f * f / 6], i * 4);
      for (let j = 0; j < 4; j++) I[i * 4 + j] = clamp(b - 1 + j, 0, n - 1);
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < m; x++) { const q = x * 4, r = y * n; tmp[y * m + x] = W[q] * src[r + I[q]] + W[q + 1] * src[r + I[q + 1]] + W[q + 2] * src[r + I[q + 2]] + W[q + 3] * src[r + I[q + 3]]; }
    for (let y = 0; y < m; y++) { const q = y * 4, a = I[q] * m, b = I[q + 1] * m, c = I[q + 2] * m, d = I[q + 3] * m; for (let x = 0; x < m; x++) out[y * m + x] = W[q] * tmp[a + x] + W[q + 1] * tmp[b + x] + W[q + 2] * tmp[c + x] + W[q + 3] * tmp[d + x]; }
    return out;
  }

  // Priority flood: finds how water leaves every cell, lowest first. order[] runs downstream to upstream.
  function route(h, n, sea, S) {
    const { order, recv, area, heap, key, fill, seen } = S; let hs = 0, cnt = 0; seen.fill(0, 0, n * n);
    const push = (i, k) => { let p = hs++; while (p > 0) { const q = (p - 1) >> 1; if (key[q] <= k) break; key[p] = key[q]; heap[p] = heap[q]; p = q; } key[p] = k; heap[p] = i; };
    const pop = () => { const r = heap[0], k = key[--hs], v = heap[hs]; let p = 0; for (;;) { let c = 2 * p + 1; if (c >= hs) break; if (c + 1 < hs && key[c + 1] < key[c]) c++; if (key[c] >= k) break; key[p] = key[c]; heap[p] = heap[c]; p = c; } key[p] = k; heap[p] = v; return r; };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; if (x === 0 || y === 0 || x === n - 1 || y === n - 1 || h[i] <= sea) { seen[i] = 1; fill[i] = h[i]; recv[i] = i; push(i, h[i]); } }
    const D = [1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1];
    while (hs) {
      const i = pop(); order[cnt++] = i; const x = i % n, y = (i / n) | 0; if (x === 0 || y === 0 || x === n - 1 || y === n - 1) { // border: only step inward
        for (let d = 0; d < 8; d++) { const j = i + D[d]; if (j < 0 || j >= n * n || Math.abs(j % n - x) > 1 || seen[j]) continue; seen[j] = 1; fill[j] = Math.max(h[j], fill[i] + 1e-3); recv[j] = i; push(j, fill[j]); } continue; }
      for (let d = 0; d < 8; d++) { const j = i + D[d]; if (seen[j]) continue; seen[j] = 1; fill[j] = Math.max(h[j], fill[i] + 1e-3); recv[j] = i; push(j, fill[j]); }
    }
    // steepest way down on the filled surface
    for (let c = 0; c < cnt; c++) { const i = order[c]; if (recv[i] === i) continue; let best = (fill[i] - fill[recv[i]]) * (Math.abs(i - recv[i]) === 1 || Math.abs(i - recv[i]) === n ? 1 : 0.7071), b = recv[i]; const x = i % n; if (x > 0 && x < n - 1 && i > n && i < n * n - n) for (let d = 0; d < 8; d++) { const j = i + D[d], s = (fill[i] - fill[j]) * (d < 4 ? 1 : 0.7071); if (s > best) { best = s; b = j; } } recv[i] = b; }
    area.fill(1, 0, n * n); for (let c = cnt - 1; c > 0; c--) { const i = order[c]; if (recv[i] !== i) area[recv[i]] += area[i]; }
    return cnt;
  }
  const scratch = n => ({ order: new Int32Array(n * n), recv: new Int32Array(n * n), area: new Float32Array(n * n), heap: new Int32Array(n * n), key: new Float32Array(n * n), fill: new Float32Array(n * n), seen: new Uint8Array(n * n) });

  function generate(seed, progress) {
    progress = progress || (() => {});
    const nz = makeNoise(seed), R = rng(seed ^ 0x51ab), TAU = Math.PI * 2;
    // Where the ground is pushed up: one long bent range, a second range beside it, sea to the south.
    const px = 0.50 + (R() - 0.5) * 0.08, py = 0.40 + (R() - 0.5) * 0.06, bend = 0.10 + R() * 0.05, ph = R() * TAU;
    const uplift = (u, v) => {
      const wu = u + 0.11 * nz.fbm(u * 5, v * 5, 4), wv = v + 0.11 * nz.fbm(u * 5 + 40, v * 5 + 7, 4);
      const c1 = py + bend * Math.sin((wu - px) * 5 + ph * 0.1) + 0.16 * (wu - px), d1 = (wv - c1) / 0.125;
      const c2 = 0.74 - 0.10 * Math.cos((wu - 0.3) * 4), d2 = (wv - c2) / 0.06;
      const main = Math.exp(-d1 * d1) * (0.50 + 1.0 * nz.fbm(wu * 9, wv * 9, 4));
      const second = 0.50 * Math.exp(-d2 * d2) * smooth(0.02, 0.22, wu) * (0.8 + 0.9 * nz.fbm(wu * 8 + 9, wv * 8, 2));
      const north = 0.34 * Math.exp(-(((wv - 0.13) / 0.06) ** 2)) * smooth(0.95, 0.7, wu);
      const hero = 1.25 * Math.exp(-(((u - px) ** 2 + (v - py - 0.01) ** 2) / 0.0030));
      const edge = smooth(-0.02, 0.10, u) * smooth(1.02, 0.90, u) * smooth(-0.02, 0.06, v) * smooth(1, 0.86, v);
      return (0.045 + 0.05 * nz.fbm(u * 14, v * 14, 3) + Math.max(0, main) + Math.max(0, second) + north + hero) * edge;
    };
    let n = 128, h = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = 20 + 60 * nz.fbm(x / 9, y / 9, 3);
    const stages = [[128, 70], [256, 26], [512, 12], [1024, 2]]; let S, done = 0; const total = 70 * 0.05 + 26 * 0.2 + 12 * 1 + 2 * 4.4;
    for (const [m, its] of stages) {
      if (m !== n) { h = resample(h, n, m); n = m; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] += (9000 / n) * nz.noise(x / 2.7 + n, y / 2.7) * smooth(0, 300, h[y * n + x]); }
      S = scratch(n); const dx = SIZE / n, U = new Float32Array(n * n), T = new Float32Array(n * n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x + .5) / n, v = (y + .5) / n; U[y * n + x] = uplift(u, v); T[y * n + x] = dx * (0.80 + 0.55 * nz.fbm(u * 60, v * 60, 3)); }
      for (let it = 0; it < its; it++) {
        const cnt = route(h, n, 0, S), dt = 1, K = 0.0052; // metres and areas are in map units tuned for these peaks
        for (let c = 0; c < cnt; c++) {
          const i = S.order[c], r = S.recv[i]; if (r === i) { const y = (i / n) | 0, x = i % n; h[i] = y > n * 0.86 || (h[i] <= 0 && x > 0 && y > 0 && x < n - 1) ? Math.max(h[i] * 0.98, -5) : 48; continue; }
          const diag = Math.abs(i - r) === 1 || Math.abs(i - r) === n ? 1 : 1.4142, a = S.area[i] * dx * dx, F = K * dt * Math.sqrt(a) / (dx * diag) * 7;
          let q = (h[i] + 130 * U[i] * dt + F * h[r]) / (1 + F); const lim = h[r] + T[i] * diag; if (q > lim) q = lim + (q - lim) * 0.12; h[i] = q;
        }
        done += m === 128 ? 0.05 : m === 256 ? 0.2 : m === 512 ? 1 : 4.4; progress(0.75 * done / total, 'Carving valleys');
      }
    }
    // Scale so the big peak is about 5,000 m.
    let mx = 0; for (let i = 0; i < h.length; i++) if (h[i] > mx) mx = h[i]; const sc = 5000 / mx; for (let i = 0; i < h.length; i++) h[i] *= sc;

    { const bi0 = (x, y) => { x = clamp(x, 0, n - 1.001); y = clamp(y, 0, n - 1.001); const a = x | 0, b = y | 0, f = x - a, g = y - b, i = b * n + a; return (h[i] * (1 - f) + h[i + 1] * f) * (1 - g) + (h[i + n] * (1 - f) + h[i + n + 1] * f) * g; }, o = new Float32Array(n * n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, e = bi0(x + 7 * nz.fbm(x / 22, y / 22, 3), y + 7 * nz.fbm(x / 22 + 50, y / 22 + 8, 3)); o[i] = e + smooth(260, 60, e) * smooth(0, 40, e) * 46 * nz.fbm(x / 16, y / 16, 3); } h = o; }

    // Glaciers and old ice: turn V valleys into wide U valleys around every big stream.
    route(h, n, 0, S); const dx = SIZE / n, src = new Int32Array(n * n).fill(-1), dist = new Float32Array(n * n).fill(1e9), wid = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) { const a = S.area[i] * dx * dx / 1e6; if (a > (h[i] > 900 ? 2.2 : 5) && h[i] > 0) { src[i] = i; dist[i] = 0; wid[i] = clamp((h[i] > 700 ? 150 : 95) * Math.pow(a, 0.40), 140, 1050); } }
    const relax = (i, j, w) => { const s = src[j]; if (s < 0) return; const x = i % n, y = (i / n) | 0, sx = s % n, sy = (s / n) | 0, d = Math.hypot(x - sx, y - sy) * dx - wid[s]; if (d < dist[i] - (src[i] === i ? wid[i] : 0) && src[i] !== i) { dist[i] = d; src[i] = s; } };
    for (let y = 1; y < n; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x; relax(i, i - 1); relax(i, i - n); relax(i, i - n - 1); relax(i, i - n + 1); }
    for (let y = n - 2; y >= 0; y--) for (let x = n - 2; x > 0; x--) { const i = y * n + x; relax(i, i + 1); relax(i, i + n); relax(i, i + n + 1); relax(i, i + n - 1); }
    const floor = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) {
      if (src[i] < 0 || h[i] <= 0) { floor[i] = 0; continue; }
      const d = src[i] === i ? 0 : Math.max(0, dist[i]), hr = h[src[i]], u = hr + 6 + d * 0.03 + d * d * 0.00105; // trough shape
      const k = 60, a = h[i], e = clamp(0.5 + 0.5 * (u - a) / k, 0, 1); h[i] = Math.max(hr * 0.999, u + (a - u) * e - k * e * (1 - e) * 0.6);
      floor[i] = smooth(420, 0, d) * (src[i] === i ? 1 : 1);
    }
    for (let k = 0; k < 3; k++) { const o = h.slice(); for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x, t = smooth(0.02, 0.5, floor[i]); if (t > 0) h[i] = lerp(o[i], (o[i] * 2 + o[i - 1] + o[i + 1] + o[i - n] + o[i + n]) / 6, t); } }
    progress(0.8, 'Filling fjords');
    for (let i = 0; i < n * n; i++) h[i] -= 34; // drown the lowest valleys: that makes the fjords

    // Lakes in the flattest valley floors.
    const lakes = [], water = new Float32Array(n * n);
    for (let t = 0; t < 6000 && lakes.length < 12; t++) {
      const x = 60 + (R() * (n - 120)) | 0, y = 60 + (R() * (n - 120)) | 0, i = y * n + x; if (floor[i] < 0.9 || h[i] < 25 || h[i] > 1100) continue;
      if (lakes.some(l => Math.hypot(l.x - x, l.y - y) < 85)) continue;
      const r = 9 + R() * 11, lvl = h[i] + 3, q = []; const L = { x, y, r, lvl }; let ok = true;
      for (let v = -r * 2 | 0; v <= r * 2; v++) for (let w = -r * 2 | 0; w <= r * 2; w++) { const d = Math.hypot(w, v) / r + 0.35 * nz.fbm((x + w) / 9, (y + v) / 9, 3), j = (y + v) * n + x + w; if (d < 1 && h[j] < lvl + 26) q.push(j); if (d < 0.6 && h[j] < lvl - 60) ok = false; }
      if (!ok || q.length < r * r * 0.7) continue; for (const j of q) { h[j] = lvl; water[j] = 1; } L.n = q.length; lakes.push(L);
    }
    progress(0.84, 'Placing airstrips');

    // Four airstrips: flattest long ground at four different heights, far enough apart.
    const M = 1024, at = (x, y) => { const u = clamp((x / SIZE + 0.5) * M - 0.5, 0, M - 1.001), v = clamp((y / SIZE + 0.5) * M - 0.5, 0, M - 1.001), a = u | 0, b = v | 0, f = u - a, g = v - b, i = b * M + a; return (h[i] * (1 - f) + h[i + 1] * f) * (1 - g) + (h[i + M] * (1 - f) + h[i + M + 1] * f) * g; };
    const wet = (x, y) => { const a = clamp(((x / SIZE + 0.5) * M) | 0, 0, M - 1), b = clamp(((y / SIZE + 0.5) * M) | 0, 0, M - 1); return water[b * M + a] > 0 || h[b * M + a] <= 1; };
    const want = [
      { name: 'Spruce Landing', id: 'SPL', kind: 'paved', len: 3200, wid: 50, lo: 15, hi: 260 },
      { name: 'Kettle Lake', id: 'KTL', kind: 'paved', len: 2700, wid: 45, lo: 60, hi: 520 },
      { name: 'Granite Pass', id: 'GRP', kind: 'snow', len: 1400, wid: 32, lo: 520, hi: 1250 },
      { name: 'Icefall Glacier', id: 'ICF', kind: 'snow', len: 1200, wid: 36, lo: 1050, hi: 2100 }];
    const relief = (x, y, e, lo) => { const R0 = lo > 500 ? 3600 : 7000, need = lo > 500 ? 800 : 1300; let m = 0; for (let k = 0; k < 12; k++) m = Math.max(m, at(x + R0 * Math.cos(k * 0.5236), y + R0 * Math.sin(k * 0.5236)) - e); return Math.max(0, need - m) / 18; }; // we want mountains in the window
    const airports = [];
    for (const w of want) {
      let best = null;
      for (let t = 0; t < 26000; t++) {
        const x = (R() - 0.5) * SIZE * 0.74, y = (R() - 0.5) * SIZE * 0.70, e = at(x, y); if (e < w.lo || e > w.hi || wet(x, y)) continue;
        let near = 1e9; for (const a of airports) near = Math.min(near, Math.hypot(a.x - x, a.z - y)); if (near < 13000) continue;
        const th = R() * Math.PI, c = Math.sin(th), s = -Math.cos(th); let sum = 0, mxd = 0, bad = false;
        for (let q = -5; q <= 5 && !bad; q++) for (const o of [-110, 0, 110]) { const X = x + c * q * w.len * 0.13 - s * o, Y = y + s * q * w.len * 0.13 + c * o; if (wet(X, Y)) { bad = true; break; } const d = Math.abs(at(X, Y) - e); sum += d; if (d > mxd) mxd = d; }
        if (bad || mxd > 110) continue;
        let clear = [0, 0]; for (const k of [0, 1]) { const g = k ? -1 : 1; for (let d = 1000; d < 9000; d += 400) { const need = at(x + c * g * d, y + s * g * d) - e - d * 0.045; if (need > clear[k]) clear[k] = need; } }
        const cost = sum / 25 + mxd * 0.9 + Math.min(clear[0], clear[1]) * 0.8 + Math.max(clear[0], clear[1]) * 0.05 + Math.hypot(x, y) / 4500 + relief(x, y, e, w.lo) + Math.max(0, near < 1e8 ? near - 30000 : 0) / 900;
        if (!best || cost < best.cost) best = { cost, x, z: y, th: clear[0] <= clear[1] ? th : th + Math.PI, elev: e, mxd, clear };
      }
      if (best) airports.push({ name: w.name, id: w.id, kind: w.kind, len: w.len, wid: w.wid, x: best.x, z: best.z, hdg: best.th, elev: best.elev, cost: best.cost, mxd: best.mxd });
    }

    // Final map: twice the detail, with warped ridges and rock roughness, flat pads under the strips.
    progress(0.88, 'Adding rock and snow');
    const big = resample(h, n, N), wat = resample(water, n, N), flo = resample(floor, n, N), H = new Float32Array(N * N), mask = new Uint8Array(N * N * 4);
    const bi = (A, x, y) => { x = clamp(x, 0, N - 1.001); y = clamp(y, 0, N - 1.001); const a = x | 0, b = y | 0, f = x - a, g = y - b, i = b * N + a; return (A[i] * (1 - f) + A[i + 1] * f) * (1 - g) + (A[i + N] * (1 - f) + A[i + N + 1] * f) * g; };
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x, w = wat[i]; let e = big[i];
        if (w > 0.45 || e <= 0) { H[i] = e <= 0 ? 0 : e; continue; }
        const calm = Math.max(smooth(0.05, 0.45, w), flo[i]), s = Math.abs(big[i + (x < N - 1 ? 1 : -1)] - e) + Math.abs(big[i + (y < N - 1 ? N : -N)] - e), rough = smooth(3, 34, s) * (1 - calm);
        const q = rough * 2.6; e = bi(big, x + q * nz.fbm(x / 11, y / 11, 2), y + q * nz.fbm(x / 11 + 31, y / 11 + 5, 2));
        e += rough * (62 * (nz.ridge(x / 13, y / 13, 4) - 0.42)) + (1 - calm) * 7 * nz.fbm(x / 7, y / 7, 3) + 1.2 * nz.noise(x / 4, y / 4) * (1 - w);
        H[i] = Math.max(e, 0.6);
      }
      if ((y & 255) === 255) progress(0.88 + 0.08 * y / N, 'Adding rock and snow');
    }
    for (const a of airports) {
      const c = Math.sin(a.hdg), s = -Math.cos(a.hdg), rad = a.len / 2 + 900, cx = (a.x / SIZE + 0.5) * N - 0.5, cy = (a.z / SIZE + 0.5) * N - 0.5, k = Math.ceil(rad / CELL);
      let sum = 0, m = 0; for (let v = -k; v <= k; v++) for (let u = -k; u <= k; u++) { const x = Math.round(cx + u), y = Math.round(cy + v), X = (x - cx) * CELL, Y = (y - cy) * CELL, al = Math.abs(X * c + Y * s), ac = Math.abs(-X * s + Y * c); if (al < a.len / 2 && ac < 100) { sum += H[y * N + x]; m++; } }
      a.elev = Math.round(sum / m * 10) / 10;
      for (let v = -k; v <= k; v++) for (let u = -k; u <= k; u++) { const x = Math.round(cx + u), y = Math.round(cy + v), X = (x - cx) * CELL, Y = (y - cy) * CELL, al = Math.max(0, Math.abs(X * c + Y * s) - a.len / 2 - 170), ac = Math.max(0, Math.abs(-X * s + Y * c) - 190), d = Math.hypot(al, ac), t = 1 - smooth(0, 560, d), i = y * N + x; H[i] = lerp(H[i], a.elev, t); if (t > 0.3) wat[i] = 0; }
    }
    // Ground cover: R forest, G glacier ice, B water, A river bed.
    route(h, n, -40, S); const acc = new Float32Array(n * n); for (let i = 0; i < n * n; i++) acc[i] = smooth(18, 60, S.area[i] * dx * dx / 1e6) * (h[i] > 0.5 ? 1 : 0); const riv = resample(acc, n, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, e = H[i], s = (Math.abs(H[i + (x < N - 1 ? 1 : -1)] - e) + Math.abs(H[i + (y < N - 1 ? N : -N)] - e)) / CELL, w = (wat[i] > 0.45 || e <= 0.01) ? 1 : 0;
      const tl = 640 + 260 * nz.fbm(x / 60, y / 60, 3), f = smooth(tl + 90, tl - 160, e) * smooth(0.85, 0.5, s) * smooth(-0.32, 0.02, nz.fbm(x / 26, y / 26, 4) + 0.10) * (1 - w) * smooth(1.5, 6, e);
      const ice = smooth(760, 980, e + 300 * nz.fbm(x / 80, y / 80, 2)) * smooth(0.12, 0.6, flo[i]) * smooth(0.75, 0.45, s), rv = smooth(0.18, 0.6, bi(riv, x + 26 * nz.fbm(x / 40, y / 40, 3), y + 26 * nz.fbm(x / 40 + 9, y / 40 + 70, 3))) * (1 - ice) * (1 - w) * smooth(1500, 1100, e);
      mask[i * 4] = 255 * f * (1 - rv); mask[i * 4 + 1] = 255 * ice; mask[i * 4 + 2] = 255 * w; mask[i * 4 + 3] = 255 * rv;
    }
    for (const a of airports) { const c = Math.sin(a.hdg), s = -Math.cos(a.hdg), k = Math.ceil((a.len / 2 + 700) / CELL), cx = (a.x / SIZE + 0.5) * N - 0.5, cy = (a.z / SIZE + 0.5) * N - 0.5; for (let v = -k; v <= k; v++) for (let u = -k; u <= k; u++) { const x = Math.round(cx + u), y = Math.round(cy + v), X = (x - cx) * CELL, Y = (y - cy) * CELL, al = Math.abs(X * c + Y * s), ac = Math.abs(-X * s + Y * c), i = (y * N + x) * 4; if (al < a.len / 2 + 420 && ac < 85) { mask[i] = 0; mask[i + 3] = 0; mask[i + 2] = 0; } if (al < a.len / 2 + 60 && ac < 150) { mask[i] = 0; mask[i + 3] = 0; mask[i + 1] = 0; mask[i + 2] = 0; } } }
    progress(0.97, 'Lighting the peaks');
    let top = 0, ti = 0; for (let i = 0; i < N * N; i++) if (H[i] > top) { top = H[i]; ti = i; }
    return { seed, H, mask, airports, peak: { x: ((ti % N + 0.5) / N - 0.5) * SIZE, z: (((ti / N | 0) + 0.5) / N - 0.5) * SIZE, h: top } };
  }

  // Ground height and slope at any point: the smooth subdivision limit surface, same maths as the shader.
  function sampler(H) {
    const mir = i => { i = ((i % (2 * N)) + 2 * N) % (2 * N); return i < N ? i : 2 * N - 1 - i; };
    return function ground(x, z, out) {
      const u = (x / SIZE + 0.5) * N - 0.5, v = (z / SIZE + 0.5) * N - 0.5, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b, F = 1 - f, G = 1 - g;
      const wx0 = F * F * F / 6, wx1 = (4 - 6 * f * f + 3 * f * f * f) / 6, wx3 = f * f * f / 6, wx2 = 1 - wx0 - wx1 - wx3, wy0 = G * G * G / 6, wy1 = (4 - 6 * g * g + 3 * g * g * g) / 6, wy3 = g * g * g / 6, wy2 = 1 - wy0 - wy1 - wy3;
      const x0 = mir(a - 1), x1 = mir(a), x2 = mir(a + 1), x3 = mir(a + 2), r0 = mir(b - 1) * N, r1 = mir(b) * N, r2 = mir(b + 1) * N, r3 = mir(b + 2) * N;
      const q0 = wx0 * H[r0 + x0] + wx1 * H[r0 + x1] + wx2 * H[r0 + x2] + wx3 * H[r0 + x3], q1 = wx0 * H[r1 + x0] + wx1 * H[r1 + x1] + wx2 * H[r1 + x2] + wx3 * H[r1 + x3], q2 = wx0 * H[r2 + x0] + wx1 * H[r2 + x1] + wx2 * H[r2 + x2] + wx3 * H[r2 + x3], q3 = wx0 * H[r3 + x0] + wx1 * H[r3 + x1] + wx2 * H[r3 + x2] + wx3 * H[r3 + x3];
      const h = wy0 * q0 + wy1 * q1 + wy2 * q2 + wy3 * q3;
      if (out) {
        const dx0 = -F * F / 2, dx1 = (3 * f * f - 4 * f) / 2, dx3 = f * f / 2, dx2 = -dx0 - dx1 - dx3, row = r => dx0 * H[r + x0] + dx1 * H[r + x1] + dx2 * H[r + x2] + dx3 * H[r + x3];
        out.sx = (wy0 * row(r0) + wy1 * row(r1) + wy2 * row(r2) + wy3 * row(r3)) / CELL; const dy0 = -G * G / 2, dy1 = (3 * g * g - 4 * g) / 2, dy3 = g * g / 2, dy2 = -dy0 - dy1 - dy3; out.sz = (dy0 * q0 + dy1 * q1 + dy2 * q2 + dy3 * q3) / CELL;
      }
      return h;
    };
  }
  // Extra maps for the graphics: coarse heights, valley floors, height ranges and a repeating noise picture.
  function prep(H) {
    const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer), half = v => { f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112, m = x & 0x7fffff; return e <= 0 ? (e < -10 ? s : s | (((m | 0x800000) >> (14 - e)))) : e >= 31 ? s | 0x7bff : s | (e << 10) | (m >> 13); };
    const L = 1024, low = new Uint16Array(L * L * 2), lo = new Float32Array(L * L);
    for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) { const i = (y * N + x) * 2, h = (H[i] + H[i + 1] + H[i + N] + H[i + N + 1]) / 4, hi = Math.floor(h / 16) * 16, k = y * L + x; lo[k] = h; low[k * 2] = half(hi); low[k * 2 + 1] = half(h - hi); }
    const F = 256; let fl = new Float32Array(F * F); for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) { let m = 1e9; for (let v = -6; v < 10; v += 2) for (let u = -6; u < 10; u += 2) m = Math.min(m, lo[Math.max(0, Math.min(L - 1, y * 4 + v)) * L + Math.max(0, Math.min(L - 1, x * 4 + u))]); fl[y * F + x] = m; }
    for (let t = 0; t < 3; t++) { const g = new Float32Array(F * F); for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) { let q = 0, c = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= F || Y >= F) continue; q += fl[Y * F + X]; c++; } g[y * F + x] = q / c; } fl = g; }
    const floor = new Uint16Array(F * F); for (let i = 0; i < F * F; i++) floor[i] = half(fl[i]);
    const mm = []; let n = N, a = H, b = H; while (n > 1) { const h = n / 2, mn = new Float32Array(h * h), mx = new Float32Array(h * h); for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const i = (y * n + x) * 2; mn[y * h + x] = Math.min(a[i], a[i + 1], a[i + n], a[i + n + 1]); mx[y * h + x] = Math.max(b[i], b[i + 1], b[i + n], b[i + n + 1]); } mm.push({ n: h, mn, mx }); a = mn; b = mx; n = h; }
    // Repeating noise: height, its slope in x and y, and a second pattern.
    const T = 512, R = rng(9), noise = (c0, oct, gain, ridge) => { const o = new Float32Array(T * T); let c = c0, amp = 1; for (let k = 0; k < oct && c <= T; k++, c *= 2, amp *= gain) { const g = new Float32Array(c * c); for (let i = 0; i < c * c; i++) g[i] = R(); const st = c / T; for (let y = 0; y < T; y++) { const v = y * st, b = v | 0, fy = v - b, sy = fy * fy * (3 - 2 * fy), r0 = b * c, r1 = ((b + 1) % c) * c; for (let x = 0; x < T; x++) { const u = x * st, d = u | 0, fx = u - d, sx = fx * fx * (3 - 2 * fx), e = (d + 1) % c; let q = (g[r0 + d] * (1 - sx) + g[r0 + e] * sx) * (1 - sy) + (g[r1 + d] * (1 - sx) + g[r1 + e] * sx) * sy; if (ridge) q = 1 - Math.abs(q * 2 - 1); o[y * T + x] += q * amp; } } } let sm = 0, s2 = 0; for (const q of o) { sm += q; s2 += q * q; } sm /= T * T; const sd = Math.sqrt(s2 / T / T - sm * sm); for (let i = 0; i < T * T; i++) o[i] = Math.max(0, Math.min(1, 0.5 + (o[i] - sm) / sd * 0.19)); return o; };
    const A = noise(6, 7, 0.56), Bn = noise(9, 6, 0.6, true), det = new Uint8Array(T * T * 4), C = noise(16, 5, 0.72);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const i = y * T + x, xp = y * T + (x + 1) % T, xm = y * T + (x + T - 1) % T, yp = ((y + 1) % T) * T + x, ym = ((y + T - 1) % T) * T + x; det[i * 4] = 255 * A[i]; det[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + 1500 * (A[xp] - A[xm] + 0.4 * (C[xp] - C[xm])))); det[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + 1500 * (A[yp] - A[ym] + 0.4 * (C[yp] - C[ym])))); det[i * 4 + 3] = 255 * Bn[i]; }
    return { low, floor, mm, det };
  }
  root.World = { prep, SIZE, N, CELL, generate, sampler, rng, makeNoise };
})(typeof self !== 'undefined' ? self : globalThis);
