"""Simple versions of the table, the chair and the mannequin for the tables in the background. They are seen from 20 units away or more, so only shape and colour count.
All points here are those of the game: x right, y up, z towards the player's back."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

FLOOR = -2.4
WIDE, LONG = 2.6, 2.75  # half a table, as in background.ts
TOP, UNDER = -0.01, -0.31

class Part:
    """One object, put together from lofted pieces."""
    def __init__(self, name, *materials):
        self.name, self.materials, self.bm = name, materials, bmesh.new(); self.uv = self.bm.loops.layers.uv.new('UVMap')

    def loft(self, material, rings, start=None, end=None, around=False):
        """A skin over rings with equally many points. `start` and `end`: None leaves the end open, 'flat' closes it, a point closes it with a tip.
        The grain runs from ring to ring, or with `around` along the rings."""
        rings = [[Vector(p) for p in r] for r in rings]; n = len(rings[0]); m = self.materials.index(material); faces = []
        big = max(rings, key=lambda r: sum((r[i] - r[i - 1]).length for i in range(n))); us = [0]
        for i in range(n): us.append(us[-1] + (big[(i + 1) % n] - big[i]).length / 4)
        vs = [0]
        for a, b in zip(rings, rings[1:]): vs.append(vs[-1] + sum((q - p).length for p, q in zip(a, b)) / n / 4)
        verts = [[self.vert(p) for p in r] for r in rings]
        def face(corners, uvs):
            f = self.bm.faces.new(corners); f.material_index = m; f.smooth = True; faces.append(f)
            for l, (u, v) in zip(f.loops, uvs): l[self.uv].uv = (v, u) if around else (u, v)
        for j in range(len(rings) - 1):
            for i in range(n):
                k = (i + 1) % n; face([verts[j][i], verts[j][k], verts[j + 1][k], verts[j + 1][i]], [(us[i], vs[j]), (us[i + 1], vs[j]), (us[i + 1], vs[j + 1]), (us[i], vs[j + 1])])
        for j, how in ((0, start), (-1, end)):
            if how is None: continue
            if how == 'flat':
                r = rings[j]; normal = (r[1] - r[0]).cross(r[n // 2] - r[0]); flat = [0, 2] if abs(normal.y) >= max(abs(normal.x), abs(normal.z)) else [0, 1] if abs(normal.z) > abs(normal.x) else [2, 1]
                f = self.bm.faces.new(verts[j]); f.material_index = m; f.smooth = True; faces.append(f)
                for l, p in zip(f.loops, r): l[self.uv].uv = (p[flat[0]] / 4, p[flat[1]] / 4)
            else:
                tip = self.vert(how); far = (Vector(how) - rings[j][0]).length / 4 * (1 if j else -1)
                for i in range(n): face([verts[j][i], verts[j][(i + 1) % n], tip], [(us[i], vs[j]), (us[i + 1], vs[j]), ((us[i] + us[i + 1]) / 2, vs[j] + far)])
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)

    def vert(self, p): return self.bm.verts.new((p[0], -p[2], p[1]))

    def rod(self, material, a, b, steps, n=6, **ends):
        """Something round from a to b; `steps` are (how far along, radius)."""
        a, b = Vector(a), Vector(b); d = (b - a).normalized(); s = d.cross(Vector((0, 0, 1) if abs(d.z) < 0.7 else (0, 1, 0))).normalized(); t = d.cross(s)
        self.loft(material, [[a.lerp(b, k) + (s * math.cos(w) + t * math.sin(w)) * r for w in turns(n)] for k, r in steps], **ends)

    def ball(self, material, at, size, n=8, bands=5, shape=lambda x, y, z: (x, y, z)):
        """An ellipsoid with its poles up and down. `shape` may bend the unit ball first."""
        def put(p): p = shape(*p); return [at[i] + size[i] * p[i] for i in range(3)]
        hs = [math.pi * j / bands for j in range(1, bands)]
        self.loft(material, [[put((math.sin(h) * math.cos(w), -math.cos(h), math.sin(h) * math.sin(w))) for w in turns(n)] for h in hs], start=put((0, -1, 0)), end=put((0, 1, 0)))

    def done(self, angle=40):
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for m in self.materials: me.materials.append(material(m))
        me.set_sharp_from_angle(angle=math.radians(angle)); o = bpy.data.objects.new(self.name, me); bpy.context.collection.objects.link(o); return o

def turns(n): return [2 * math.pi * (i + 0.5) / n for i in range(n)]
def rounded(x, z, r, y, steps, mid=0):
    """The outline of a plate with half the size x by z and round corners."""
    return [(cx * (x - r) + r * math.cos(w), y, mid + cz * (z - r) + r * math.sin(w)) for q, (cx, cz) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]) for w in [math.pi / 2 * (q + i / steps) for i in range(steps + 1)]]
def upright(x, y, z, w, d): return [(x + a * w, y, z + b * d) for a, b in [(1, 1), (-1, 1), (-1, -1), (1, -1)]]

def table():
    p = Part('crowd_table', 'wood')
    # The top with its rim: a soft edge, a round nose, a groove and a smaller step below. The mats of the players lie within the flat part.
    rim = [(0.05, TOP), (0.012, -0.03), (0, -0.075), (0.02, -0.15), (0.075, -0.175), (0.075, -0.21), (0.15, UNDER)]
    p.loft('wood', [rounded(WIDE - i, LONG - i, 0.3 - i, y, 4) for i, y in rim], start='flat', end='flat', around=True)
    # The frame, four boards between the legs. The corners in their middles are there for the light: at the legs it is dark.
    X, Z, low, t = WIDE - 0.4, LONG - 0.4, -0.66, 0.05
    for s in (-1, 1):
        p.loft('wood', [[(e, y, s * Z + z) for y, z in ((UNDER, t), (low, t), (low, -t), (UNDER, -t))] for e in (0.15 - X, 0, X - 0.15)])
        p.loft('wood', [[(s * X + x, y, e) for y, x in ((UNDER, t), (low, t), (low, -t), (UNDER, -t))] for e in (0.15 - Z, 0, Z - 0.15)])
    # The legs: a square block where the frame is, then turned: a ring, a vase, a long taper, an ankle and a foot.
    turned = [(-0.75, 0.1), (-0.82, 0.155), (-0.9, 0.095), (-1.2, 0.165), (-1.9, 0.095), (-2.1, 0.08), (-2.17, 0.125), (-2.3, 0.12), (FLOOR, 0.085)]
    for x in (-X, X):
        for z in (-Z, Z):
            p.loft('wood', [upright(x, y, z, 0.15, 0.15) for y in (UNDER, -0.75)], end='flat')
            p.loft('wood', [[(x + r * math.cos(w), y, z + r * math.sin(w)) for w in turns(8)] for y, r in turned])
    return p.done(50)

def chair():
    p = Part('crowd_chair', 'chair', 'cushion')
    # The seat, and a thick cushion on it.
    p.loft('chair', [rounded(0.52, 0.52, 0.08, y, 1, 0.02) for y in (1.0, 1.15)], start='flat', end='flat')
    p.loft('cushion', [rounded(0.49 - i, 0.44 - i, 0.14 - i, y, 2, -0.05) for i, y in ((0.02, 1.15), (0, 1.24), (0.06, 1.32))], end='flat')
    # The front legs, thinner at the floor.
    for x in (-0.41, 0.41): p.loft('chair', [upright(x, 1.0, -0.38, 0.065, 0.065), upright(x, 0, -0.4, 0.042, 0.042)], end='flat')
    # The legs behind go on as the posts of the back and lean.
    for s in (-1, 1): p.loft('chair', [upright(s * x, y, z, w, w) for x, y, z, w in ((0.41, 0, 0.53, 0.042), (0.43, 1.05, 0.46, 0.065), (0.44, 1.7, 0.49, 0.058), (0.45, 2.5, 0.6, 0.045))], start='flat')
    # The top rail, bent back and higher in its middle.
    bow = lambda x: 0.6 + 0.1 * (1 - (x / 0.54) ** 2)
    rail = []
    for i in range(7):
        x = -0.54 + 0.18 * i; k = 1 - (x / 0.54) ** 2; hi, lo, z = 2.6 + 0.15 * k, 2.39 + 0.05 * k, bow(x)
        rail.append([(x, hi, z + 0.045), (x, lo, z + 0.03), (x, lo, z - 0.055), (x, hi, z - 0.04)])
    p.loft('chair', rail, start='flat', end='flat')
    # Four slats.
    for x in (-0.27, -0.09, 0.09, 0.27): p.loft('chair', [upright(x * k, y, z, 0.048, 0.02) for k, y, z in ((0.92, 1.1, 0.47), (1, 1.75, 0.53), (1.05, 2.45, bow(x) - 0.01))])
    # Bars between the legs.
    for x in (-0.415, 0.415): p.loft('chair', [upright_z(x, 0.42, z, 0.026, 0.035) for z in (-0.4, 0.51)])
    p.loft('chair', [[(x, 0.42 + a, 0.05 + b) for a, b in ((0.035, 0.026), (0.035, -0.026), (-0.035, -0.026), (-0.035, 0.026))] for x in (-0.41, 0.41)])
    return p.done()
def upright_z(x, y, z, w, h): return [(x + a * w, y + b * h, z) for a, b in [(1, 1), (-1, 1), (-1, -1), (1, -1)]]

def body():
    p = Part('crowd_body', 'skin', 'joint', 'shoe')
    chest, head = Vector((0, 1.93, -0.05)), Vector((0, 2.57, -0.3))
    def oval(y, z, x, d, n=10): return [(x * math.cos(w), y, z + d * math.sin(w)) for w in turns(n)]
    # The pelvis, a wooden block with round edges, sits on the cushion.
    p.loft('skin', [oval(y, 0, x, d, 8) for y, x, d in ((-0.12, 0.13, 0.09), (-0.02, 0.2, 0.13), (0.12, 0.17, 0.11))], start='flat', end='flat')
    # The spine with a ball at the waist, up into the ribs. It has corners beside every joint, or the shadow in the joint would darken all of it.
    p.rod('skin', (0, 0, 0), (0, 1.24, -0.03), [(0.09, 0.065), (0.24, 0.058), (0.47, 0.052), (0.69, 0.052), (0.9, 0.058), (1, 0.062)])
    p.ball('joint', (0, 0.72, -0.015), (0.09, 0.08, 0.09), 8, 4)
    # The ribs: wide at the shoulders, narrow at the waist.
    p.loft('skin', [oval(*r) for r in ((1.22, -0.03, 0.09, 0.07), (1.42, -0.04, 0.155, 0.115), (1.75, -0.05, 0.2, 0.14), (1.96, -0.05, 0.19, 0.11), (2.05, -0.06, 0.09, 0.06))], start='flat', end='flat')
    # The neck reaches into the head.
    p.rod('skin', (0, 2.0, -0.06), head, [(0, 0.075), (0.28, 0.06), (0.8, 0.055)])
    for s in (-1, 1):
        # The balls the arms begin at.
        p.ball('joint', (s * 0.27, chest.y, chest.z), (0.08, 0.08, 0.08), 7, 5)
        # The thigh and the shin with a slight swell, and the knee between them.
        hip, knee, ankle = (s * 0.13, 0, -0.02), (s * 0.3, 0, -0.8), (s * 0.3, -1.33, -0.75)
        p.rod('skin', hip, knee, [(0, 0.07), (0.27, 0.077), (0.85, 0.055), (1, 0.05)], 7)
        p.rod('skin', knee, ankle, [(0, 0.05), (0.3, 0.068), (0.9, 0.044), (1, 0.042)], 7)
        p.ball('joint', knee, (0.078, 0.078, 0.078), 8, 5)
        # The shoe, from the sole up: long to the front, with a round toe.
        def sole(y, front, behind, w): return [(s * 0.3 + w * x, y, -0.75 - front * f if f > 0 else -0.75 - behind * f) for x, f in ((0.6, -1), (1, -0.35), (1, 0.5), (0.65, 0.88), (0, 1), (-0.65, 0.88), (-1, 0.5), (-1, -0.35), (-0.6, -1))]
        p.loft('shoe', [sole(-1.45, 0.26, 0.11, 0.092), sole(-1.38, 0.265, 0.115, 0.1), sole(-1.31, 0.12, 0.09, 0.065)], start='flat', end='flat')
    return p.done(60)

def head():
    p = Part('crowd_head', 'skin')
    # An egg: a round skull that is longest behind, and a narrow chin a little to the front.
    def egg(x, y, z):
        k = 1 - 0.32 * max(0, -y) ** 1.3; return x * k, y, z * k + 0.12 * max(0, -y)
    p.ball('skin', (0, 0, 0), (0.275, 0.33, 0.3), 12, 7, egg); return p.done(180)

def limb():
    p = Part('crowd_limb', 'skin')
    # Half an arm. The game makes it long and thin. Closed, as the elbow shows the ends.
    p.loft('skin', [[(r * math.cos(w), y, r * math.sin(w)) for w in turns(6)] for y, r in ((0, 0.85), (0.4, 1), (1, 0.8))], start='flat', end='flat'); return p.done(70)

def hand():
    p = Part('crowd_hand', 'skin')
    # A loose fist. It is the same to both sides and to both ends, since the game does not turn it for the other player or the other hand.
    p.ball('skin', (0, -0.08, 0), (0.84, 0.74, 1), 8, 5, lambda x, y, z: (x * (1 + 0.12 * y), y, z))
    # The thumb lies over the top.
    p.ball('skin', (0, 0.5, 0), (0.34, 0.33, 0.66), 6, 3); return p.done(60)

reset()
parts = [table(), chair(), body(), head(), limb(), hand()]
if 'preview' in sys.argv:
    # Beside each other, only for the picture.
    for o, (x, y, z) in zip(parts, [(0, 0, 0), (3.6, FLOOR, 1.2), (3.6, FLOOR + 1.45, -1.5), (3.4, 1.1, 1.2), (4.9, -1, 1.5), (5.4, -1, -1)]): o.location = (x, -z, y)
finish('crowd', parts, 2340)
