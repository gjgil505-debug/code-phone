// The hangar. Sizes, weights, wing areas and engine power follow the published figures for each real aircraft,
// loaded for a normal flight. Lift and drag slopes are standard textbook values for each kind of wing.
// Units: metres, kilograms, newtons, watts. m = flying weight, cg = height of the centre of mass above the ground.
(function (root) {
  'use strict';
  const D = Math.PI / 180;
  const base = { CL0: 0.30, CLa: 5.1, CD0: 0.030, K: 0.052, stall: 16, flapL: 0.95, flapD: 0.055, mdd: 0.70, wave: 0.12, roll: 60, pitch: 22, gmax: 3.8, amax: 13, fbw: false, retract: false, skis: false, tail: false, eng: 1, bank: 58, flapMax: 1 };
  const P = (id, name, kind, o) => Object.assign({}, base, { id, name, kind }, o);
  const LIST = [
    P('c182', 'Cessna 182 Skylane', 'Bush plane', { len: 8.84, span: 10.97, S: 16.2, c: 1.5, m: 1180, I: [1950, 2900, 1400], prop: { P: 171500, eff: 0.86, T0: 3500, rpm: 2450, idle: 700, blades: 3, dia: 2.08 }, cg: 1.30, skis: true,
      gear: [[-1.35, 0.42], [1.35, 0.42], [0, -1.85]], vs: 49, vr: 55, vref: 65, cruise: 140, ceil: 18100, eye: [-0.28, 0.62, -0.35], chase: 13, blurb: 'Easy to fly. A good first plane.' }),
    P('pa18', 'Piper Super Cub', 'Bush plane', { len: 6.88, span: 10.73, S: 16.6, c: 1.6, m: 720, I: [1050, 1550, 900], CD0: 0.036, stall: 17, prop: { P: 111900, eff: 0.80, T0: 2900, rpm: 2500, idle: 650, blades: 2, dia: 1.93 }, cg: 1.22, skis: true, tail: true,
      gear: [[-0.95, -0.42], [0.95, -0.42], [0, 4.35]], vs: 38, vr: 42, vref: 52, cruise: 100, ceil: 19000, eye: [0, 0.62, -0.25], chase: 11, blurb: 'Tiny, light and slow. Lands almost anywhere.' }),
    P('dhc2', 'DHC-2 Beaver', 'Bush plane', { len: 9.22, span: 14.63, S: 23.2, c: 1.59, m: 2200, I: [5200, 8300, 5000], CD0: 0.036, stall: 16, prop: { P: 335600, eff: 0.80, T0: 7000, rpm: 2300, idle: 600, blades: 3, dia: 2.59 }, cg: 1.58, skis: true, tail: true,
      gear: [[-1.55, -0.55], [1.55, -0.55], [0, 5.3]], vs: 52, vr: 56, vref: 68, cruise: 125, ceil: 18000, eye: [-0.36, 0.86, -1.00], chase: 16, blurb: 'The plane that opened up Alaska. Big radial engine.' }),
    P('at802', 'Air Tractor AT-802', 'Crop duster', { len: 10.87, span: 18.06, S: 37.25, c: 2.07, m: 4900, I: [15500, 27500, 17500], CD0: 0.034, stall: 16, prop: { P: 1007000, eff: 0.80, T0: 19000, rpm: 1700, idle: 900, blades: 5, dia: 2.92 }, cg: 2.05, tail: true,
      gear: [[-1.55, -0.75], [1.55, -0.75], [0, 5.9]], vs: 70, vr: 74, vref: 88, cruise: 190, ceil: 13000, eye: [0, 1.42, 0.55], chase: 18, blurb: 'Crop duster and fire bomber. Hold Spray to drop its load.', spray: true }),
    P('p51', 'P-51D Mustang', 'Fighter', { len: 9.83, span: 11.28, S: 21.8, c: 2.0, m: 4175, I: [15300, 19500, 9200], CL0: 0.18, CLa: 4.9, CD0: 0.0175, K: 0.066, stall: 17, prop: { P: 1111000, eff: 0.84, T0: 18500, rpm: 3000, idle: 700, blades: 4, dia: 3.4, blower: 0.55 }, cg: 1.75, tail: true, retract: true, mdd: 0.74, roll: 90, pitch: 34, gmax: 7, amax: 14, bank: 72,
      gear: [[-1.80, -0.72], [1.80, -0.72], [0, 5.2]], vs: 87, vr: 95, vref: 115, cruise: 315, ceil: 41900, eye: [0, 0.92, 0.45], chase: 14, blurb: 'The famous World War 2 fighter. Fast, loud and nimble.' }),
    P('f16', 'F-16C Fighting Falcon', 'Fighter', { len: 15.06, span: 9.96, S: 27.87, c: 3.45, m: 11800, I: [75000, 85000, 12900], CL0: 0.05, CLa: 3.9, CD0: 0.0185, K: 0.115, stall: 27, flapL: 0.40, flapD: 0.04, jet: { T: 76300, ab: 127000, spool: 0.6 }, cg: 1.95, retract: true, fbw: true, mdd: 0.90, wave: 0.028, roll: 220, pitch: 45, gmax: 9, amax: 22, bank: 80,
      gear: [[-1.18, 0.75], [1.18, 0.75], [0, -3.25]], vs: 115, vr: 145, vref: 150, cruise: 500, ceil: 50000, eye: [0, 1.18, -3.15], chase: 21, blurb: 'Very quick to turn. Full throttle lights the afterburner.' }),
    P('f35', 'F-35A Lightning II', 'Fighter', { len: 15.7, span: 10.7, S: 42.7, c: 4.6, m: 18500, I: [115000, 140000, 22000], CL0: 0.05, CLa: 3.6, CD0: 0.0205, K: 0.125, stall: 30, flapL: 0.40, flapD: 0.04, jet: { T: 125000, ab: 191000, spool: 0.6 }, cg: 2.05, retract: true, fbw: true, mdd: 0.90, wave: 0.030, roll: 190, pitch: 42, gmax: 9, amax: 24, bank: 80,
      gear: [[-1.95, 0.85], [1.95, 0.85], [0, -4.1]], vs: 118, vr: 150, vref: 150, cruise: 500, ceil: 50000, eye: [0, 1.20, -4.25], chase: 23, blurb: 'Stealth fighter. The strongest single jet engine in any fighter.' }),
    P('lj35', 'Learjet 35A', 'Private jet', { len: 14.83, span: 12.04, S: 23.53, c: 2.1, m: 6900, I: [27000, 48000, 24000], CL0: 0.18, CLa: 5.0, CD0: 0.022, K: 0.060, stall: 15, flapL: 1.0, flapD: 0.07, jet: { T: 31200, spool: 0.35 }, cg: 1.45, retract: true, mdd: 0.80, wave: 0.16, roll: 70, pitch: 24, gmax: 4, amax: 12, eng: 2,
      gear: [[-1.25, 0.60], [1.25, 0.60], [0, -5.55]], vs: 97, vr: 118, vref: 125, cruise: 430, ceil: 45000, eye: [-0.36, 0.55, -4.55], chase: 21, blurb: 'Small private jet that climbs like a fighter.' }),
    P('b707', 'Boeing 707-320B', 'Airliner', { len: 46.61, span: 44.42, S: 283, c: 6.9, m: 98000, I: [6.5e6, 1.12e7, 5.0e6], CL0: 0.22, CLa: 4.8, CD0: 0.0175, K: 0.050, stall: 15, flapL: 1.15, flapD: 0.08, jet: { T: 320000, spool: 0.16 }, cg: 4.6, retract: true, mdd: 0.84, wave: 0.22, roll: 24, pitch: 9, gmax: 2.5, amax: 11, eng: 4, bank: 45,
      gear: [[-3.35, 1.6], [3.35, 1.6], [0, -16.3]], vs: 105, vr: 135, vref: 135, cruise: 470, ceil: 39000, eye: [-0.55, 1.50, -17.75], chase: 62, blurb: 'The airliner that started the jet age. Heavy, so plan ahead.' }),
    P('b744', 'Boeing 747-400', 'Airliner', { len: 70.66, span: 64.44, S: 525, c: 8.3, m: 235000, I: [3.6e7, 5.4e7, 2.0e7], CL0: 0.24, CLa: 4.9, CD0: 0.0165, K: 0.048, stall: 15, flapL: 1.35, flapD: 0.09, jet: { T: 1060000, spool: 0.13 }, cg: 6.0, retract: true, mdd: 0.86, wave: 0.24, roll: 18, pitch: 8, gmax: 2.5, amax: 11, eng: 4, bank: 42,
      gear: [[-5.5, 2.2], [5.5, 2.2], [0, -23.4]], vs: 115, vr: 145, vref: 140, cruise: 490, ceil: 43000, eye: [-0.55, 5.60, -24.1], chase: 92, blurb: 'The Queen of the Skies. As big as it gets here.' })
  ];
  // Points that can touch the ground, from the real outline of each plane.
  for (const a of LIST) {
    a.sit = a.tail ? ({ at802: 9, p51: 11 }[a.id] || 10) * D : 0; a.rise = a.tail ? Math.tan(a.sit) * (a.gear[2][1] - a.gear[0][1]) : 0; // tail-wheel planes rest nose-up
    const hs = a.span / 2, big = a.len > 40, low = ['at802', 'p51', 'lj35', 'b707', 'b744'].includes(a.id), front = a.id === 'b707' ? -20.4 : a.id === 'b744' ? -30.4 : a.id === 'lj35' ? -6.9 : a.id === 'f35' ? -7.3 : a.id === 'f16' ? -7.4 : -a.len * 0.29, back = front + a.len * 0.97;
    a.wingY = low ? (big ? -a.cg * 0.30 : a.id === 'at802' ? -0.55 : -0.55) : a.id === 'f16' || a.id === 'f35' ? 0.12 : a.id === 'dhc2' ? 1.05 : 0.92; a.front = front; a.back = back;
    const tipY = a.wingY + hs * (a.id === 'b707' ? 0.122 : a.id === 'b744' ? 0.122 : a.id === 'at802' ? 0.062 : a.id === 'p51' ? 0.085 : a.id === 'lj35' ? 0.045 : a.id === 'c182' ? 0.02 : 0), belly = -a.cg * (big ? 0.46 : a.id === 'lj35' ? 0.56 : a.id === 'f16' || a.id === 'f35' ? 0.50 : a.id === 'pa18' || a.id === 'dhc2' ? 0.465 : a.tail ? 0.42 : 0.52); a.tipY = tipY; a.belly = belly;
    const b = big ? 1.4 : 1, tz = a.id === 'b707' ? 7.5 : a.id === 'b744' ? 13 : a.id === 'f16' || a.id === 'f35' ? 2.2 : 0.2;
    a.hull = [{ x: -hs, y: tipY, z: tz, part: 'wingL', tough: 1.6 * b }, { x: hs, y: tipY, z: tz, part: 'wingR', tough: 1.6 * b }, { x: -hs * 0.5, y: (a.wingY + tipY) / 2, z: tz * 0.4, part: 'body', tough: 6 }, { x: hs * 0.5, y: (a.wingY + tipY) / 2, z: tz * 0.4, part: 'body', tough: 6 },
      { x: 0, y: a.tail ? 0.05 : a.id === 'b707' ? 0.6 : a.id === 'b744' ? 1.5 : 0.15, z: back - a.len * 0.04, part: 'tail', tough: 4 }, { x: 0, y: belly * 0.8, z: front * 0.9, part: 'nose', tough: 6 }, { x: 0, y: belly, z: front * 0.35, part: 'body', tough: 7.5 }, { x: 0, y: belly, z: back * 0.30, part: 'body', tough: 7.5 },
      { x: 0, y: a.cg * 1.2, z: back - 0.5, part: 'tail', tough: 4 }, { x: 0, y: a.cg * 0.75, z: 0, part: 'body', tough: 6 }];
  }
  root.Fleet = { LIST, get: id => LIST.find(a => a.id === id) || LIST[0], D };
})(typeof self !== 'undefined' ? self : globalThis);
