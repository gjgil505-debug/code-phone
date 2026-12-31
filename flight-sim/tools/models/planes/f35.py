"""F-35 Lightning II. Every setting a plane file can have is shown or named here.

SRC      FlightGear aircraft folder.            FILES  (mesh, its XML or None, (aft, right, up) offset, name prefix), ...
SKIP     objects to leave out (regex).          BY     [(property regex, input or held number)], tried before the defaults in convert.py.
HOLD     {object regex: number} hold all of that object's moves at a value.
SCALE, OFFSET  fit to the game: point * SCALE + OFFSET (x right, y up, z aft). Wheels must stand on y = -cg from js/fleet.js.
part(name, c)  which breakable part a triangle (centre c) belongs to: nose body rear wingL wingLx wingR wingRx gear0 (left) gear1 (right)
               gear2 (nose or tail wheel) prop canopy; crew = anything hidden when you sit inside.
mat(name, tex, m)  key into MATS for this object (m = AC3D material), or None to drop it.
MATS     {key: {map: (file, size, quality), roughMap: same, rough, metal, color, env, glass, tint, opacity, alpha, bump, emissive, dirt}}.  tweak(prims, np) may edit shapes.
Inputs: ail elev rud flap gear comp0 comp1 comp2 wheel steer prop fan ab thr (see js/models.js).
"""
import re
CREDIT = 'F-35 model from FlightGear FGAddon (F-35B), GPL v3.'
SRC = 'F-35B'
FILES = [('F-35B.ac', 'F-35B.xml'), ('Gear.ac', 'Gear.xml'), ('Engine.ac', 'Engine.xml')]
SKIP = r'^(pylons|fan|box|case|ReheatL|plume|FlameModel|lights|fuel (intake|lever|box))$'
BY = [(r'mixture', 1.0), (r'baydoors|canopy|slat|speedbrake|nozzle', 0.0)]
SCALE, OFFSET = 1.0, (0, -0.173, 0.0)
def part(n, c):
    m = re.match(r'(?:wheel|gear\d)\.([FLR])', n)
    if m: return {'L': 'gear0', 'R': 'gear1', 'F': 'gear2'}[m[1]]
    if n in ('canopy', 'arch'): return 'canopy'
    if abs(c[0]) > 1.95 and c[2] < 4.3: s = 'wingL' if c[0] < 0 else 'wingR'; return s + ('x' if abs(c[0]) > 3.4 else '')
    return 'nose' if c[2] < -4.6 else 'rear' if c[2] > 3.2 else 'body'
def mat(n, tex, m):
    if n == 'canopy': return 'glass'
    if n.startswith(('wheel', 'gear')): return 'gear'
    if n.startswith('Nozzle') or n == 'engine': return 'hot'
    return 'skin'
MATS = {'skin': dict(map=('Default.png', 2048, 84), rough=.52, metal=.25, bump=1.0, dirt=.5), 'gear': dict(map=('Gear.png', 512, 80), rough=.45, metal=.1), 'hot': dict(map=('Engine.png', 512, 80), rough=.4, metal=.85), 'glass': dict(glass=1, tint=0x2a1c06, opacity=.42)}
LAMPS = []
