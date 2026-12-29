"""The chair every player sits on: four turned, splayed legs with bars between them, a wooden seat with a buttoned cushion, and a raked, curved back
with a card's diamond cut out of its middle slat. All coordinates here are the game's (x, y up, z towards the chair's back), from the floor under the seat."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

reset()
bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
WOOD, CLOTH, METAL = 0, 1, 2
pieces = 0

def blender(p): return Vector((p[0], -p[2], p[1]))

def face(verts, uvs, mat):
    """A face, unless corners that fall together leave nothing of it."""
    keep = [i for i, v in enumerate(verts) if v is not verts[i - 1]]
    if len(keep) < 3: return None
    f = bm.faces.new([verts[i] for i in keep]); f.material_index = mat; f.smooth = True
    for l, i in zip(f.loops, keep): l[uv].uv = uvs[i]
    return f

def loft(rings, mat=WOOD, flat=False, mats=None, loop=False):
    """A skin over rings of equally many points, with lids. The grain runs from ring to ring, or for `flat` pieces from front to back. A ring of one point is a tip.
    `loop` joins the last ring to the first instead of closing both with lids."""
    global pieces; pieces += 1; shift = (pieces * 0.37) % 1  # another bit of the wood for each piece
    n = max(len(r) for r in rings); vs = []
    for r in rings:
        v = [bm.verts.new(blender(p)) for p in r]; vs.append(v * n if len(v) == 1 else v)
    if loop: rings = rings + rings[:1]; vs = vs + vs[:1]
    mids = [sum((Vector(p) for p in r), Vector()) / len(r) for r in rings]; faces = []; along = 0
    # How far around each point is, on the thickest ring. The picture goes around to the far side and back again the same way, so that it meets itself without a seam.
    steps = max(([(Vector(r[(j + 1) % len(r)]) - Vector(r[j])).length for j in range(len(r))] for r in rings), key=sum); girth = sum(steps)
    around = [min(s, girth - s) for s in (sum(steps[:j]) for j in range(len(steps) + 1))]
    # Seen from above, with the sides folded out, so that the texture is not stretched down them.
    high = max(p[1] for r in rings for p in r); out = lambda c, p: (c + (high - p[1]) * max(-1, min(1, c / 0.4))) / 4
    plane = lambda p: (out(p[0], p) + shift, out(p[2], p))
    for i in range(len(rings) - 1):
        step = (mids[i + 1] - mids[i]).length
        for j in range(n):
            k = (j + 1) % n; q = [vs[i][j], vs[i][k], vs[i + 1][k], vs[i + 1][j]]
            if flat: t = [plane((v.co.x, v.co.z, -v.co.y)) for v in q]
            else: a, b = around[j] / 4 + shift, around[j + 1] / 4 + shift; t = [(a, along / 4), (b, along / 4), (b, (along + step) / 4), (a, (along + step) / 4)]
            faces.append(face(q, t, mats[i] if mats else mat))
        along += step
    if not loop:
        for e, r in ((0, rings[0]), (-1, rings[-1])):
            if len(r) > 1: faces.append(face(vs[e], [plane(p) for p in r], (mats[e] if mats else mat)))
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in faces if f])

def turned(a, b, profile, sides=10, mats=None, level=False):
    """A round bar from a to b, as from a lathe. `profile` is pairs of (how far along, radius).
    `level` keeps its rings flat on the floor, for legs."""
    a, b = Vector(a), Vector(b); d = (b - a).normalized(); u = d.cross(Vector((0.3, 0.1, 1)) if abs(d.z) < 0.8 else Vector((1, 0, 0))).normalized(); w = d.cross(u)
    if level: u, w = Vector((1, 0, 0)), Vector((0, 0, 1))
    loft([[a.lerp(b, t) + (u * math.cos(x) + w * math.sin(x)) * r for x in (2 * math.pi * j / sides for j in range(sides))] for t, r in profile], mats=mats)

def outline(x, z0, z1, r, y, bow=0.0):
    """A rectangle with round corners, seen from above: 32 points. `bow` rounds the front and the sides out a little."""
    cx, cz = x - r, (z1 - z0) / 2 - r; mid = (z0 + z1) / 2; pts = []
    for q, (sx, sz) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        for i in range(6):
            t = (q + i / 5) * math.pi / 2; pts.append([sx * cx + r * math.cos(t), mid + sz * cz + r * math.sin(t)])
        nx, nz = [(-1, 1), (-1, -1), (1, -1), (1, 1)][q]; t = (q + 1) * math.pi / 2  # two more on the straight side that follows
        p = (sx * cx + r * math.cos(t), mid + sz * cz + r * math.sin(t)); e = (nx * cx + r * math.cos(t), mid + nz * cz + r * math.sin(t))
        pts += [[p[0] + (e[0] - p[0]) * f, p[1] + (e[1] - p[1]) * f] for f in (1 / 3, 2 / 3)]
    return [(px * (1 - bow * ((pz - mid) / (z1 - mid)) ** 2), y, pz) for px, pz in pts]

# --- The seat: a board with a round upper edge and a deeper chamfer below, so that it looks light.
loft([outline(0.52 - i, -0.5 + i, 0.5 - i, 0.13 - i / 2, y) for i, y in ((0.06, 1.045), (0.015, 1.085), (0, 1.11), (0, 1.145), (0.012, 1.168), (0.035, 1.175))], flat=True)

# --- The legs, turned and splayed, with a ring, a belly and a brass shoe.
LEG = [(0, 0.034), (0.02, 0.04), (0.08, 0.041), (0.085, 0.035), (0.28, 0.049), (0.46, 0.061), (0.61, 0.05), (0.66, 0.038), (0.685, 0.058), (0.72, 0.058), (0.745, 0.04), (0.94, 0.058), (1, 0.06)]
FEET = {}
for sx in (-1, 1):
    for foot, top in ((-0.455, -0.36), (0.57, 0.38)):
        a, b = Vector((sx * 0.475, 0, foot)), Vector((sx * 0.385, 1.07, top)); FEET[sx, foot < 0] = (a, b)
        turned(a, b, LEG, mats=[METAL] * 3 + [WOOD] * 9, level=True)
at = lambda sx, front, y: FEET[sx, front][0].lerp(FEET[sx, front][1], y / 1.07)

# --- The bars between the legs: one on each side, one across between those, and a higher one in front and behind.
BAR = [(0, 0.024), (0.08, 0.024), (0.3, 0.034), (0.5, 0.04), (0.7, 0.034), (0.92, 0.024), (1, 0.024)]
for sx in (-1, 1): turned(at(sx, True, 0.4), at(sx, False, 0.4), BAR, 8)
turned(at(-1, True, 0.4).lerp(at(-1, False, 0.4), 0.5), at(1, True, 0.4).lerp(at(1, False, 0.4), 0.5), BAR, 8)
for front in (True, False): turned(at(-1, front, 0.6), at(1, front, 0.6), BAR, 8)

# --- The back. Everything in it lies on one surface, which leans back and is hollow towards the sitter.
def back(x, y):
    s = max(0, (y - 1.17) / 1.4); return 0.445 + 0.155 * s ** 1.25 + 0.085 * min(1, s) * (1 - (x / 0.5) ** 2)

# Posts: thickest above the seat, slender below the rail on top.
def post(sx):
    rings = []
    for y, r in ((1.12, 0.044), (1.2, 0.045), (1.3, 0.036), (1.44, 0.04), (1.62, 0.042), (1.85, 0.039), (2.1, 0.035), (2.33, 0.031), (2.47, 0.031)):
        x = sx * (0.425 + 0.035 * (y - 1.17) / 1.3); rings.append([(x + r * math.cos(t), y, back(x, y) + r * math.sin(t)) for t in (2 * math.pi * j / 10 for j in range(10))])
    loft(rings)
for sx in (-1, 1): post(sx)

def rail(stations, thick):
    """A bent board across the back. Stations are (x, bottom, top, how much of the thickness)."""
    shape = [(-1, -0.55), (-0.7, -1), (0.7, -1), (1, -0.55), (1, 0.55), (0.7, 1), (-0.7, 1), (-1, 0.55)]  # across the thickness, up
    rings = []
    for x, lo, hi, k in stations:
        ring = []
        for d, h in shape:
            y = (lo + hi) / 2 + (hi - lo) / 2 * h; edge = 0.016
            if abs(h) < 1: y = lo + edge if h < 0 else hi - edge
            ring.append((x, y, back(x, y) + d * thick * k))
        rings.append(ring)
    loft(rings)

# The top rail: high in the middle, with a soft dip and round ears at its ends.
def top_rail():
    st = []
    for i in range(17):
        x = -0.5 + i / 16; c = math.cos(math.pi * x / 0.84) if abs(x) < 0.42 else 0
        st.append((x, 2.4 + 0.05 * (1 - (x / 0.5) ** 2), 2.565 + 0.15 * c ** 1.5 + 0.02 * (abs(x) / 0.5) ** 4, 1))
    first, last = st[0], st[-1]
    st = [(-0.52, first[1] + 0.045, first[2] - 0.045, 0.55), (-0.514, first[1] + 0.018, first[2] - 0.018, 0.85)] + st + [(0.514, last[1] + 0.018, last[2] - 0.018, 0.85), (0.52, last[1] + 0.045, last[2] - 0.045, 0.55)]
    rail(st, 0.036)
top_rail()
# The low rail, just above the cushion.
rail([(x, 1.47 + 0.02 * (1 - (x / 0.43) ** 2), 1.57 + 0.02 * (1 - (x / 0.43) ** 2), 1) for x in (-0.43, -0.38, -0.25, -0.12, 0, 0.12, 0.25, 0.38, 0.43)], 0.024)

# Two narrow slats on each side, fanning out, waisted at the bottom.
def slat(x0, x1):
    rings = []
    for y, w in ((1.54, 0.026), (1.66, 0.025), (1.8, 0.03), (1.95, 0.039), (2.12, 0.046), (2.28, 0.039), (2.4, 0.029), (2.46, 0.029)):
        x = x0 + (x1 - x0) * (y - 1.54) / 0.92; z = back(x, y)
        rings.append([(x + dx * w, y, z + dz * 0.014) for dx, dz in ((-1, 0), (-0.6, -1), (0.6, -1), (1, 0), (0.6, 1), (-0.6, 1))])
    loft(rings)
for sx in (-1, 1): slat(sx * 0.185, sx * 0.215); slat(sx * 0.305, sx * 0.345)

# The wide slat in the middle, like a vase, with the diamond. Both halves share the middle line where there is no hole.
def middle_slat():
    st = [(1.55, 0.062, 0), (1.62, 0.056, 0), (1.69, 0.057, 0), (1.76, 0.067, 0), (1.85, 0.088, 0), (1.94, 0.107, 0), (2.02, 0.116, 0.032), (2.11, 0.116, 0.064), (2.2, 0.104, 0.032), (2.29, 0.083, 0), (2.38, 0.07, 0), (2.48, 0.072, 0)]
    faces = []; cols = []; t = 0.017
    for y, w, h in st:
        z = back(0, y); V = lambda x, d: bm.verts.new(blender((x, y, z + d))); row = {}
        for side in (-1, 1):
            row[side] = [V(side * h, -t), V(side * (w - 0.014), -t), V(side * w, 0), V(side * (w - 0.014), t), V(side * h, t)] if h or side < 0 else [row[-1][0], V(w - 0.014, -t), V(w, 0), V(w - 0.014, t), row[-1][4]]
        cols.append(row)
    U = lambda v: (v.co.x / 4 + 0.11, v.co.z / 4)
    for i in range(len(st) - 1):
        for side in (-1, 1):
            a, b = cols[i][side], cols[i + 1][side]
            for j in range(5):
                if j == 4 and not (st[i][2] or st[i + 1][2]): continue  # the inside of the hole
                k = (j + 1) % 5; q = [a[j], a[k], b[k], b[j]]; faces.append(face(q, [U(v) for v in q], WOOD))
    for row in (cols[0], cols[-1]): q = row[-1][:4] + [row[-1][4]] + row[1][3:0:-1]; faces.append(face(q, [U(v) for v in q], WOOD))
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in faces if f])
middle_slat()

# --- The cushion: puffed up to its border, hollow in the middle, where a button pulls it down.
def cushion():
    X, Z0, Z1 = 0.485, -0.47, 0.355; ring = lambda i, y, r=0.13: outline(X - i, Z0 + i, Z1 - i, max(r - i / 3, 0.03), y, 0.02)
    rings = [ring(0.05, 1.168), ring(0.012, 1.19), ring(0, 1.225), ring(0, 1.26), ring(0.012, 1.3), ring(0.04, 1.337), ring(0.085, 1.357), ring(0.15, 1.354), ring(0.24, 1.336)]
    mid = (Z0 + Z1) / 2; rings += [[(r * math.cos(t), y, mid + r * math.sin(t)) for t in ((math.atan2(p[2] - mid, p[0])) for p in rings[-1])] for r, y in ((0.085, 1.322), (0.035, 1.306))]
    loft(rings, CLOTH, flat=True)
    # Piping around the widest place.
    path = ring(0.004, 1.243); tube = []
    for j, p in enumerate(path):
        a, b = Vector(path[j - 1]), Vector(path[(j + 1) % len(path)]); d = (b - a).normalized(); out = Vector((d.z, 0, -d.x))
        tube.append([Vector(p) + (out * math.cos(t) + Vector((0, 1, 0)) * math.sin(t)) * 0.024 for t in (2 * math.pi * i / 5 for i in range(5))])
    loft(tube, CLOTH, loop=True)
    # The button.
    loft([[(r * math.cos(t), y, mid + r * math.sin(t)) for t in (2 * math.pi * i / 10 for i in range(10))] for r, y in ((0.03, 1.3), (0.036, 1.313), (0.024, 1.322))] + [[(0, 1.325, mid)]], CLOTH, flat=True)
cushion()

me = bpy.data.meshes.new('chair'); bm.to_mesh(me); bm.free()
for m in ('chair', 'cushion', 'metal'): me.materials.append(material(m))
me.set_sharp_from_angle(angle=math.radians(48))
chair = bpy.data.objects.new('chair', me); bpy.context.scene.collection.objects.link(chair)
finish('chair', [chair], 4500)
