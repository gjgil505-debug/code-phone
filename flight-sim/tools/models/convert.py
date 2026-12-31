"""Turn a FlightGear aircraft (AC3D meshes, XML animations, paint) into one small file the game loads.

  python3 -I tools/models/convert.py <plane id> <folder holding the FlightGear aircraft folders> [out folder]

Each plane has a settings file in planes/<id>.py. See planes/f35.py for every setting.
Coordinates everywhere after reading: metres, x right, y up, z towards the tail.
"""
import sys, os, re, json, base64, io, math, struct
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np, ac3d, xml.etree.ElementTree as ET
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

NUM = lambda e, k, d=0.0: float((e.findtext(k) or d) if e is not None else d)
G = lambda x, y, z: (y, z, x)  # FlightGear XML axes (aft, right, up) to game axes
DEFAULT_BY = [  # FlightGear property -> game input. A number means "held at this value".
    (r'left-aileron|right-aileron|aileron', 'ail'), (r'elevator|stabilizer', 'elev'), (r'rudder', 'rud'), (r'flap', 'flap'), (r'gear/gear(\[0\])?/position', 'gear'), (r'gear/gear\[\d\]/position', 'gear'),
    (r'gear/gear(\[0\])?/compression', 'comp2'), (r'gear/gear\[1\]/compression', 'comp0'), (r'gear/gear\[2\]/compression', 'comp1'), (r'gear.*(roll|wheel-)speed', 'wheel'), (r'steering|caster|steer-', 'steer'), (r'engines?/engine.*(rpm)', 'prop'), (r'engines?/engine.*(n1|n2)', 'fan'), (r'.', 0.0)]

def animations(xml, by, off):
    r = ET.fromstring(re.sub(r'<\?xml[^>]*\?>', '', open(xml, errors='replace').read())); out = []
    for a in r.findall('animation'):
        t = (a.findtext('type') or '').strip()
        if t not in ('rotate', 'translate', 'spin'): continue
        names = [(o.text or '').strip() for o in a.findall('object-name')]; prop = (a.findtext('property') or '').strip(); inp = next(v for k, v in by if re.search(k, prop))
        ax, ce = a.find('axis'), a.find('center'); c = [0, 0, 0]
        if ax is not None and ax.find('x1-m') is not None:
            p = [NUM(ax, k) for k in ('x1-m', 'y1-m', 'z1-m')]; q = [NUM(ax, k) for k in ('x2-m', 'y2-m', 'z2-m')]; d = np.subtract(q, p); c = list(np.add(p, q) / 2)
        else: d = np.array([NUM(ax, k) for k in 'xyz']) if ax is not None else np.zeros(3)
        if ce is not None: c = [NUM(ce, k) for k in ('x-m', 'y-m', 'z-m')]
        l = np.linalg.norm(d)
        if l < 1e-9: continue
        d = d / l; E = [(float(e.findtext('ind')), float(e.findtext('dep'))) for e in a.iter('entry')]
        fac = NUM(a, 'factor', 1.0); of = NUM(a, 'offset-deg' if t != 'translate' else 'offset-m'); lo = a.find('min-deg' if t != 'translate' else 'min-m'); hi = a.find('max-deg' if t != 'translate' else 'max-m')
        if t == 'spin': k = 'spin'
        elif E: k = E
        else:
            v0, v1 = -1.0 * fac + of, 1.0 * fac + of; L = float(lo.text) if lo is not None else -1e9; H = float(hi.text) if hi is not None else 1e9; cl = lambda v: max(L, min(H, v)); k = [(-1.0, cl(v0)), (0.0, cl(of)), (1.0, cl(v1))]
        if isinstance(inp, str) and inp.startswith('comp') and k != 'spin': u = .12 if re.search(r'-m\b', prop) else .4 if re.search(r'-ft\b', prop) else 1; k = [(x / u, v) for x, v in k]  # game input: 1 = standing on its wheels
        # condition-only and view-only animations end up held at 0 and are baked in below
        out.append(dict(names=names, prop=prop, by=inp, t='t' if t == 'translate' else 'r', k=k, c=list(np.array(G(*c)) + G(*off)), d=list(G(*d))))
    return out

def curve(k, x):
    if k == 'spin': return 0.0
    if x <= k[0][0]: return k[0][1]
    for (a, u), (b, v) in zip(k, k[1:]):
        if x <= b: return u + (v - u) * (x - a) / max(b - a, 1e-9)
    return k[-1][1]

def matrix(a, v):
    M = np.eye(4); d = np.array(a['d'])
    if a['t'] == 't': M[:3, 3] = d * v; return M
    s, c = math.sin(math.radians(v)), math.cos(math.radians(v)); x, y, z = d; C = 1 - c
    R = np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]]); p = np.array(a['c']); M[:3, :3] = R; M[:3, 3] = p - R @ p; return M

def find(base, n):
    b = n.replace('\\', '/').split('/')[-1].lower()
    for r, _, fs in os.walk(base):
        for f in sorted(fs):
            if f.lower() == b: return os.path.join(r, f)

def occlusion(P, N, T, rays=48, far=4.0, scale=1.0):
    """How much open sky each vertex sees, 0..1."""
    from embreex import rtcore_scene as rs; from embreex.mesh_construction import TriangleMesh
    sc = rs.EmbreeScene(); TriangleMesh(sc, T.astype('f4')); n = len(P); rng = np.random.default_rng(1); hit = np.zeros(n); far *= scale
    i = np.arange(rays) + .5; ph = np.pi * (1 + 5 ** .5) * i; cz = np.sqrt(1 - i / rays); sr = np.sqrt(i / rays); a = np.where(np.abs(N[:, :1]) > .8, np.array([[0, 1, 0]]), np.array([[1, 0, 0]])); tx = np.cross(a, N); tx /= np.maximum(np.linalg.norm(tx, axis=1, keepdims=True), 1e-9); ty = np.cross(N, tx)
    for j in range(rays):
        r = rng.random(n) * 6.283; ca, sa = np.cos(ph[j] + r), np.sin(ph[j] + r); D = tx * (sr[j] * ca)[:, None] + ty * (sr[j] * sa)[:, None] + N * cz[j]; res = sc.run((P + N * .006 * scale).astype('f4'), D.astype('f4'), np.full(n, far, 'f4'), query='DISTANCE'); hit += np.where(res < far * .999, 1 - (np.clip(res, 0, far) / far) ** .7, 0)
    return 1 - hit / rays

def main():
    pid, raw = sys.argv[1], sys.argv[2]; out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(HERE, '../../models'); C = {}; exec(compile(open(os.path.join(HERE, 'planes', pid + '.py')).read(), pid, 'exec'), C)
    base = os.path.join(raw, C['SRC'], 'Models'); by = list(C.get('BY', [])) + DEFAULT_BY; skip = re.compile(C.get('SKIP', r'^\b$')); part, mat = C['part'], C['mat']; prims = []; texs = {}; hold = C.get('HOLD', {})
    for F in C['FILES']:
        acf, xml, off, pre = (list(F) + [None] * 4)[:4]; off = off or (0, 0, 0); pre = pre or ''; M, O = ac3d.read(os.path.join(base, acf)); A = animations(os.path.join(base, xml), by, off) if xml else []; up = {o['name']: o['parent'] for o in O}
        for o in O:
            nm = pre + o['name']
            if skip.search(nm): continue
            fam = {o['name']}; q = o['parent']; g = 0
            while q and g < 20: fam.add(q); q = up.get(q); g += 1
            ch = []; B = np.eye(4)  # moves: the first listed is the outermost
            for a in A:
                if not (fam & set(a['names'])) and a['names']: continue
                h = next((v for k, v in hold.items() if re.search(k, nm) and not isinstance(v, dict)), None)
                b = a['by'] if h is None else h
                if isinstance(b, (int, float)): S = matrix(a, curve(a['k'], b)); ch.append(('fix', S)) if not np.allclose(S, np.eye(4), atol=1e-5) else None
                elif a['names']: ch.append(('mv', dict(a, by=b)))
            for mt, ds, P, N, U in ac3d.tri(o):
                P = P.reshape(-1, 3, 3).astype('f8') + G(*off); N = N.reshape(-1, 3, 3); U = U.reshape(-1, 3, 2); K = mat(nm, o['tex'], M[mt])
                if K is None: continue
                prims.append(dict(n=nm, P=P, N=N.astype('f8'), U=U, ds=ds, mat=K, ch=ch, tex=o['tex'], col=M[mt]['rgb']))
    if C.get('tweak'): prims = C['tweak'](prims, np) or prims
    # fixed poses are baked in; moves that come after a fixed pose are carried along with it
    for p in prims:
        B = np.eye(4); mv = []
        for k, a in p['ch']:
            if k == 'fix': B = B @ a
            else: a = dict(a); a['c'] = list((B @ np.array([*a['c'], 1]))[:3]); a['d'] = list(B[:3, :3] @ np.array(a['d'])); mv.append(a)
        p['ch'] = mv; s = p['P'].shape; p['P'] = (p['P'].reshape(-1, 3) @ B[:3, :3].T + B[:3, 3]).reshape(s); p['N'] = (p['N'].reshape(-1, 3) @ B[:3, :3].T).reshape(s)
    # fit to the game's plane: scale about the origin, then move
    fs, fo = C.get('SCALE', 1.0), np.array(C.get('OFFSET', (0, 0, 0)), 'f8')
    for p in prims:
        p['P'] = p['P'] * fs + fo
        for a in p['ch']: a['c'] = list(np.array(a['c']) * fs + fo); a['k'] = [(x, v * fs) for x, v in a['k']] if a['t'] == 't' and a['k'] != 'spin' else a['k']
    allT = np.concatenate([p['P'] for p in prims if p['mat'] not in C.get('CLEAR', ('glass',))]); big = max(np.ptp(allT[:, :, 0]), np.ptp(allT[:, :, 2])) / 15
    groups = {}; chains = []; ck = {}
    for p in prims:
        key = json.dumps([[a['by'], a['t'], a['k'], np.round(a['c'], 4).tolist(), np.round(a['d'], 5).tolist()] for a in p['ch']]); c = ck.setdefault(key, len(ck))
        if c == len(chains): chains.append([dict(by=a['by'], t=a['t'], k=a['k'] if a['k'] == 'spin' else [[round(x, 4), round(v, 4)] for x, v in a['k']], c=np.round(a['c'], 4).tolist(), d=np.round(a['d'], 5).tolist()) for a in p['ch']])
        P = p['P'].astype('f4'); mid = P.mean(1); names = np.array([part(p['n'], m) for m in mid])
        for pn in np.unique(names):
            i = names == pn; groups.setdefault((str(pn), c, p['mat'], bool(p['ds'])), []).append((P[i], p['N'][i], p['U'][i], np.tile(np.array(p['col'], 'f4'), (int(i.sum()), 3, 1))))
    meta = dict(id=pid, nodes=[], chains=chains, mats={}, lamps=C.get('LAMPS', []), prop=C.get('PROP'), credit=C.get('CREDIT', '')); blob = bytearray(); ntri = nv = 0
    for (pn, c, mk, ds), L in sorted(groups.items(), key=lambda q: q[0][:3] + (q[0][3],)):
        P, N, U, K = (np.concatenate([l[j] for l in L]).reshape(-1, d) for j, d in ((0, 3), (1, 3), (2, 2), (3, 3))); N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9); ao = occlusion(P, N, allT, C.get('RAYS', 48), 2.2, max(big, .5)) if C.get('AO', True) and mk not in C.get('CLEAR', ('glass',)) else np.ones(len(P))
        lo, hi = P.min(0), P.max(0); sp = np.maximum(hi - lo, 1e-6); q = np.round((P - lo) / sp * 65535).astype('u2'); n = np.round(np.clip(N, -1, 1) * 127).astype('i1'); um, ux = U.min(0), U.max(0); us = np.maximum(ux - um, 1e-6); t = np.round((U - um) / us * 65535).astype('u2'); a8 = np.round(np.clip(ao, 0, 1) * 255).astype('u1'); k8 = np.round(np.clip(K, 0, 1) * 255).astype('u1')
        # welding: corners that share place, paint and direction become one, with their shade averaged
        rec = np.concatenate([q.astype('i4'), (n.astype('i4') + 4) // 8, t.astype('i4'), k8.astype('i4')], 1); _, first, inv = np.unique(rec, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); cnt = np.bincount(inv); a8 = np.round(np.bincount(inv, a8) / cnt).astype('u1'); idx = inv.reshape(-1, 3); idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
        V = len(first); wide = V > 65535; pad = lambda: blob.extend(b'\0' * (-len(blob) % 4)); node = dict(part=pn, chain=c, mat=mk, ds=int(ds), v=V, i=int(idx.size), wide=int(wide), lo=np.round(lo, 5).tolist(), sp=np.round(sp, 5).tolist(), um=np.round(um, 6).tolist(), us=np.round(us, 6).tolist(), at=len(blob))
        blob += q[first].tobytes(); pad(); blob += np.concatenate([n[first], a8[:, None].view('i1')], 1).tobytes(); blob += t[first].tobytes(); pad(); blob += np.concatenate([k8[first], np.full((V, 1), 255, 'u1')], 1).tobytes(); blob += idx.astype('u4' if wide else 'u2').tobytes(); pad(); meta['nodes'].append(node); ntri += len(idx); nv += V
    T = {}
    for k, m in C['MATS'].items():
        m = dict(m)
        for slot in ('map', 'roughMap'):
            if m.get(slot):
                f, size, q = (list(m[slot]) + [80])[:3] if not isinstance(m[slot], str) else (m[slot], 2048, 80); key = slot + ':' + f
                if key not in T:
                    im = C['image'](f, base, Image) if C.get('image') else None; im = im or Image.open(find(base, f)); im = im.convert('RGBA' if m.get('alpha') else 'RGB'); s = min(1, size / max(im.size)); im = im.resize([max(4, 2 ** round(math.log2(d * s))) for d in im.size], Image.LANCZOS); b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=6); T[key] = 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode(); print('  paint', f, im.size, len(b.getvalue()) // 1024, 'KB')
                m[slot] = key
        meta['mats'][k] = m
    os.makedirs(out, exist_ok=True); dst = os.path.join(out, pid + '.js'); open(dst, 'w').write('// ' + (C.get('CREDIT') or '') + ' Made by tools/models/convert.py; see models/CREDITS.md.\nModels.add(' + json.dumps(pid) + ',' + json.dumps(dict(meta=meta, tex=T, bin=base64.b64encode(bytes(blob)).decode()), separators=(',', ':')) + ');\n')
    lo, hi = allT.reshape(-1, 3).min(0), allT.reshape(-1, 3).max(0); print(pid, 'triangles', ntri, 'corners', nv, 'draws', len(meta['nodes']), 'file', os.path.getsize(dst) // 1024, 'KB'); print('  x %.2f..%.2f  y %.2f..%.2f  z %.2f..%.2f' % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    for i in range(3):
        g = [n for n in meta['nodes'] if n['part'] == 'gear%d' % i]
        if g:
            low = 1e9
            for p in prims:
                if part(p['n'], p['P'][0].mean(0)) != 'gear%d' % i: continue
                A = np.eye(4)
                for a in p['ch']: A = A @ matrix(a, curve(a['k'], 1.0 if a['by'] == 'gear' or str(a['by']).startswith('comp') else 0.0))
                low = min(low, (p['P'].reshape(-1, 3) @ A[1, :3] + A[1, 3]).min())
            print('  gear%d standing lowest %.3f (must be -cg from js/fleet.js)' % (i, low)); print('  gear%d lowest %.3f  x %.2f..%.2f z %.2f..%.2f' % (i, min(n['lo'][1] for n in g), min(n['lo'][0] for n in g), max(n['lo'][0] + n['sp'][0] for n in g), min(n['lo'][2] for n in g), max(n['lo'][2] + n['sp'][2] for n in g)))
    print('  parts', sorted({n['part'] for n in meta['nodes']}), 'moves', sorted({a['by'] for c in chains for a in c}))
main()
