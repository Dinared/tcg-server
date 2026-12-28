"""The right hand of the wooden mannequin, in two poses: `hold` (the right edge of a fan of cards) and `rest` (flat on the table). The game mirrors them for the left.

All numbers are in coordinates of the game, from the wrist joint: +X right, +Y up, +Z towards the player."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

WRIST = 0.05
SKIN, JOINT = 0, 1
def blender(p): return Vector((p.x, -p.z, p.y))

class Hand:
    """Collects closed pieces, each made of rings of points, into one object."""
    def __init__(self, name):
        self.name = name; self.bm = bmesh.new(); self.uv = self.bm.loops.layers.uv.new('UVMap')

    def loft(self, rings, start, end, mats=None):
        """A closed skin over rings with equally many points, with a point at each end. The grain runs along it (1 UV unit is 4 units)."""
        n = len(rings[0]); mid = [sum(r, Vector()) / n for r in rings]
        girth = max(sum((r[i] - r[i - 1]).length for i in range(n)) for r in rings) / 4
        along = [(mid[0] - start).length / 4]
        for a, b in zip(mid, mid[1:]): along.append(along[-1] + (b - a).length / 4)
        vs = [[self.bm.verts.new(blender(p)) for p in r] for r in rings]; ends = [self.bm.verts.new(blender(p)) for p in (start, end)]; faces = []
        def face(corners, mat):
            f = self.bm.faces.new([c[0] for c in corners]); f.material_index = mat; f.smooth = True; faces.append(f)
            for l, c in zip(f.loops, corners): l[self.uv].uv = (c[1] * girth, c[2])
        for j in range(n):
            k = (j + 1) % n; u, w = j / n, (j + 1) / n
            for i in range(len(rings) - 1):
                face([(vs[i][j], u, along[i]), (vs[i][k], w, along[i]), (vs[i + 1][k], w, along[i + 1]), (vs[i + 1][j], u, along[i + 1])], mats[i] if mats else SKIN)
            face([(vs[0][k], w, along[0]), (vs[0][j], u, along[0]), (ends[0], (u + w) / 2, 0)], SKIN if not mats else mats[0])
            face([(vs[-1][j], u, along[-1]), (vs[-1][k], w, along[-1]), (ends[1], (u + w) / 2, along[-1] + (end - mid[-1]).length / 4)], SKIN if not mats else mats[-1])
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)

    def wrist(self, sides=10, rows=6):
        """The ball the forearm ends in."""
        rings = [[Vector((math.sin(a) * math.cos(b), -math.cos(a), math.sin(a) * math.sin(b))) * WRIST for b in (math.tau * j / sides for j in range(sides))] for a in (math.pi * i / rows for i in range(1, rows))]
        self.loft(rings, Vector((0, -WRIST, 0)), Vector((0, WRIST, 0)), [JOINT] * (rows - 2))

    def palm(self, sections, start, end, across, thick, sides=14):
        """A rounded block: every section is (centre, half width, half thickness). Rather square than oval, like carved wood."""
        def point(c, w, t, a):
            x, y = math.cos(a), math.sin(a); x, y = (math.copysign(abs(q) ** 0.75, q) for q in (x, y))
            return Vector(c) + Vector(across) * x * w + Vector(thick) * y * t
        self.loft([[point(c, w, t, math.tau * (j + 0.5) / sides) for j in range(sides)] for c, w, t in sections], Vector(start), Vector(end))

    def finger(self, points, r, sides=8):
        """A finger through its points: the root inside the palm, the joints, and the centre of its round tip. Each joint is a darker band in a shallow groove."""
        p = [Vector(q) for q in points]; q = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
        def at(s):
            i = min(int(s), len(p) - 2); t = s - i; a, b, c, d = q[i:i + 4]
            return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
        # Where the rings are, how thick, and what the piece after each is made of.
        last = len(p) - 1; rows = [(0, 0.55, SKIN), (0.35, 0.94, SKIN)]
        for i in range(1, last):
            e = 0.008 / (p[i + 1] - p[i]).length, 0.008 / (p[i] - p[i - 1]).length; thin = 1 - 0.07 * i
            rows += [(i - 2.1 * e[1], thin * 1.07, SKIN), (i - e[1], thin * 0.9, JOINT), (i + e[0], thin * 0.88, SKIN), (i + 2.1 * e[0], thin * 1.02, SKIN)]
            rows += [(i + 0.55, thin * 0.96, SKIN)]
        end = 1 - 0.07 * last; rows += [(last, end, SKIN)]
        rings, side, mats = [], None, []
        def ring(c, d, radius):
            nonlocal side
            side = (side - d * side.dot(d)).normalized() if side else d.cross(Vector((0.31, 0.9, 0.17))).normalized()
            other = d.cross(side); rings.append([c + (side * math.cos(a) + other * math.sin(a)) * radius for a in (math.tau * j / sides for j in range(sides))])
        for s, k, m in rows:
            d = (at(min(last, s + 0.02)) - at(max(0, s - 0.02))).normalized(); ring(at(s), d, r * k); mats.append(m)
        # The round tip.
        for a in (35, 65): ring(p[-1] + d * r * end * math.sin(math.radians(a)), d, r * end * math.cos(math.radians(a))); mats.append(SKIN)
        self.loft(rings, p[0], p[-1] + d * r * end, mats[:-1])

    def object(self):
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for m in ('skin', 'joint'): me.materials.append(material(m))
        o = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(o); return o

def hold():
    """Points up, with its palm behind and beside the right edge of the cards, which are in the plane z = 0 at x < 0.02, y > 0.1."""
    h = Hand('hold'); h.wrist()
    h.palm([((0.012, 0.03, -0.004), 0.040, 0.036), ((0.032, 0.065, -0.012), 0.058, 0.044), ((0.076, 0.103, -0.022), 0.052, 0.049), ((0.083, 0.16, -0.028), 0.058, 0.050),
            ((0.087, 0.215, -0.034), 0.054, 0.045), ((0.084, 0.258, -0.044), 0.047, 0.038), ((0.080, 0.280, -0.043), 0.030, 0.022)],
           (0.008, 0.02, -0.002), (0.078, 0.287, -0.044), (1, 0, 0), (0, 0, 1))
    # Index to little finger, behind the cards: an arch away from them, and the tips against them.
    for y, up, reach, r in ((0.252, 0.066, 0.150, 0.0265), (0.203, 0.046, 0.166, 0.0275), (0.156, 0.026, 0.152, 0.0265), (0.116, 0.021, 0.115, 0.0235)):
        tip = -0.0125 - r * 0.79
        h.finger([(0.078, y, -0.046), (0.012, y + up * 0.35, -0.079), (-0.055 - (reach - 0.115) * 0.4, y + up * 0.72, -0.072), (-reach + r * 0.4, y + up, tip)], r)
    # The thumb comes around the edge and lies on the front.
    h.finger([(0.088, 0.115, -0.005), (0.088, 0.180, 0.038), (0.018, 0.232, 0.062), (-0.075, 0.262, 0.0372)], 0.031)
    return h.object()

def rest():
    """Lies on the table, which is at y = -0.115: the heel and the fingertips touch it, the knuckles are higher."""
    h = Hand('rest'); h.wrist()
    h.palm([((0, -0.006, -0.028), 0.040, 0.036), ((0.002, -0.044, -0.060), 0.066, 0.056), ((0.004, -0.062, -0.095), 0.084, 0.0525), ((0.004, -0.0615, -0.145), 0.096, 0.050),
            ((0.004, -0.052, -0.190), 0.099, 0.040), ((0.004, -0.050, -0.218), 0.092, 0.030), ((0.004, -0.050, -0.232), 0.078, 0.017)],
           (0, 0, -0.018), (0.004, -0.050, -0.237), (1, 0, 0), (0, 1, 0))
    # Index to little finger, a little spread.
    for x, out, long, r in ((-0.067, -0.022, 0.385, 0.0265), (-0.020, -0.008, 0.410, 0.0275), (0.030, 0.016, 0.392, 0.0265), (0.073, 0.034, 0.345, 0.0235)):
        end = -long + r * 0.8; tip = -0.1147 + r * 0.79; root = -0.175; a = root + (end - root) * 0.33; b = root + (end - root) * 0.68
        h.finger([(x * 0.95, -0.054, root), (x + out * 0.3, -0.037, a), (x + out * 0.7, -0.052, b), (x + out, tip, end)], r)
    h.finger([(-0.050, -0.068, -0.075), (-0.098, -0.066, -0.127), (-0.124, -0.072, -0.187), (-0.126, -0.0903, -0.247)], 0.0305)
    return h.object()

if __name__ == '__main__':
    reset(); finish('hand', [hold(), rest()], 3000, ao=0.55, distance=0.12)
