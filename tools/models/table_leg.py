"""The leg of the big table: a classic turned leg, as if cut from one square post on a lathe..

It is one closed skin of rings from top to bottom, all with the same number of corners. Where a square block goes over into the round, the lathe cuts the
corners of the post first and the middles of its sides last, so the block ends in an arc on every side: the shoulder.
"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

SIDES = 24              # a multiple of 8
EIGHTH = SIDES // 8     # steps from the middle of a side to the corner
BEVEL = 0.016           # of the edges of the square blocks
TOP, LOW = 0.2, 0.15    # half the width of the block at the top and of the one for the low bar
GIRTH = 2 * math.pi * 0.14  # the grain runs straight down, so all round rings share one width in U: that of a middling radius
WOOD, JOINT = 0, 1

def curve(points, steps):
    """A smooth line (Catmull-Rom) through (y, radius) points, with so many steps between each two."""
    p = [points[0], *points, points[-1]]; out = []
    for i in range(1, len(p) - 2):
        for s in range(steps):
            t = s / steps
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for a, b, c, d in zip(*p[i - 1:i + 3])))
    return out + [points[-1]]

def bead(top, bottom, inner, outer, steps):
    """A half round ring that stands out from radius `inner` to `outer`."""
    return [((top + bottom) / 2 + (top - bottom) / 2 * math.cos(math.pi * i / steps), inner + (outer - inner) * math.sin(math.pi * i / steps)) for i in range(steps + 1)]

def columns():
    """For each corner of a ring: the quarter turn of its side of the post, and its step from the middle of that side (0 in the middle, +-EIGHTH at the edge)."""
    return [divmod(k + EIGHTH, 2 * EIGHTH) for k in range(SIDES)]

def on_post(i, half):
    """Angle from the middle of the side and distance from the axis of a corner of the square post. The last step on each side is the bevel."""
    edge = half - BEVEL; j = abs(i); mid = edge + BEVEL * math.sqrt(0.5)
    x, z = (mid, mid) if j == EIGHTH else (half, edge * j / (EIGHTH - 1))
    return math.atan2(math.copysign(z, i), x), math.hypot(x, z)

class Leg:
    """Collects rings: the points of each, the V of each point (in units), the material of the band below it, and what it is."""
    def __init__(self): self.rings = []; self.v = 0; self.last = None

    def round(self, points, mat=WOOD):
        """Rings turned on the lathe, from (y, radius) points. V follows the surface, so nothing stretches on the beads."""
        for y, r in points:
            if self.last: self.v -= math.dist((y, r), self.last)
            self.last = (y, r)
            self.rings.append(([(r * math.cos(2 * math.pi * k / SIDES), r * math.sin(2 * math.pi * k / SIDES), y) for k in range(SIDES)], [self.v] * SIDES, mat, 'round'))

    def flat(self, y, half):
        """A square ring: the flat end of the top block."""
        self.rings.append((*self.cut(half, lambda i, a, d: (a, d, y), y), WOOD, 'block')); self.last = (y, half)

    def shoulder(self, corner, middle, half, steps, down):
        """The arcs that end a block, and the round-over between them and the turned part. The arcs run from height `corner` at the edges to `middle` in the
        middle of each side. `down`: the block is above it. The round-over ends a little beyond `middle`, a little thinner than the post."""
        full = on_post(EIGHTH, half)[1]; end = middle + (middle - corner) * 0.3; thin = half * 0.93
        def height(r): return corner + (middle - corner) * math.sqrt(max(0, 1 - ((r - half) / (full - half)) ** 2)) if r > half else middle
        first = self.last; rows = []
        for s in range(steps + 1):
            def at(i, a, d, t=s / steps):
                turn = math.sin(t * math.pi / 2)                            # it turns over: outwards first, then inwards
                angle = a * (1 - t) + 2 * math.pi * i / SIDES * t
                return angle, min(d + (thin - d) * (1 - math.cos(t * math.pi / 2)), half / math.cos(angle)), height(d) + (end - height(d)) * turn    # never outside the post
            rows.append(at)
        for s, at in (list(enumerate(rows)) if down else list(enumerate(rows))[::-1]):
            self.rings.append((*self.cut(half, at, first[0]), WOOD, 'block' if s == 0 else 'round'))
        y = end if down else corner; self.v -= abs(y - first[0]); self.last = (y, thin if down else half)

    def cut(self, half, at, start):
        """The points of a ring that `at` gives as angle, distance and height for each corner of the post, and their V, counted from height `start`."""
        pts, vs = [], []
        for quarter, i in columns():
            i -= EIGHTH; a, r, y = at(i, *on_post(i, half)); a += quarter * math.pi / 2
            pts.append((r * math.cos(a), r * math.sin(a), y)); vs.append(self.v + y - start)
        return pts, vs

def shape():
    leg = Leg()
    # The square block where the frame of the table joins, and its shoulder.
    leg.flat(0, TOP)
    leg.shoulder(-0.42, -0.472, TOP, 3, down=True)
    # A hollow neck, and the big bead under it.
    leg.round(curve([(-0.491, 0.134), (-0.528, 0.115), (-0.57, 0.138)], 2))
    leg.round(bead(-0.576, -0.654, 0.138, 0.18, 6))
    # The vase: a slim neck, a full belly high up, and a long taper.
    leg.round([(-0.66, 0.117), (-0.69, 0.114), (-0.72, 0.131), (-0.755, 0.154), (-0.785, 0.168), (-0.815, 0.176), (-0.85, 0.179), (-0.888, 0.175), (-0.935, 0.163), (-1.01, 0.139), (-1.09, 0.113), (-1.165, 0.095), (-1.225, 0.088), (-1.258, 0.09), (-1.282, 0.097)])
    # A thin light ring where the taper ends.
    leg.round(bead(-1.286, -1.328, 0.1, 0.128, 5), JOINT)
    # A cove that opens towards the lower block.
    leg.round(curve([(-1.332, 0.098), (-1.37, 0.1), (-1.425, 0.126)], 2))
    # The square block for the low bar, 0.3 wide, flat from -1.5 to -1.74, with a shoulder at both ends.
    leg.shoulder(-1.5, -1.455, LOW, 3, down=False)
    leg.shoulder(-1.74, -1.778, LOW, 3, down=True)
    # The bun foot under a short neck, flat on the floor.
    leg.round([(-1.792, 0.098), (-1.814, 0.098), (-1.819, 0.125), (-1.837, 0.156), (-1.86, 0.176), (-1.888, 0.187), (-1.92, 0.187), (-1.954, 0.175), (-1.99, 0.149), (-2.02, 0.112)])
    return leg.rings

def build():
    rings = shape(); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    loops = [[bm.verts.new(p) for p in r[0]] for r in rings]; blocks = {}; around = [0] * len(rings)
    for n in range(len(rings) - 1):
        block = rings[n][3] == rings[n + 1][3] == 'block'
        for k in range(SIDES):
            j = (k + 1) % SIDES; f = bm.faces.new((loops[n][k], loops[n + 1][k], loops[n + 1][j], loops[n][j])); f.smooth = True; f.material_index = rings[n][2]
            for l, kk, nn in zip(f.loops, (k, k, k + 1, k + 1), (n, n + 1, n + 1, n)): l[uv].uv = (kk / SIDES * GIRTH / 4, rings[nn][1][kk % SIDES] / 4)
            if block:   # the sides of a block are wider than the round parts, so there U is the real distance around the post
                blocks[len(bm.faces) - 1] = (k, k, j, j); a, b = loops[n][k].co, loops[n][j].co; wide = math.dist(a.xy, b.xy)
                for l, x in zip(f.loops, (0, 0, wide, wide)): l[uv].uv.x = (around[n] + x) / 4
                around[n] += wide
    # The flat ends.
    for f in (bm.faces.new(loops[0]), bm.faces.new(loops[-1][::-1])):
        for l in f.loops: l[uv].uv = (l.vert.co.x / 4, l.vert.co.y / 4)
    # Crisp around the blocks and where the chisel cut a step, soft everywhere else.
    bm.faces.index_update()
    for e in bm.edges:
        a, b = (f.index in blocks for f in e.link_faces)
        e.smooth = (a and b) or (a == b and e.calc_face_angle(0) < math.radians(38))
    me = bpy.data.meshes.new('leg'); bm.to_mesh(me); bm.free()
    # The sides of the blocks are flat for the light, and only the bevel between them is round.
    normals = [(0, 0, 0)] * len(me.loops); cols = columns()
    for f, ks in blocks.items():
        for l, k in zip(me.polygons[f].loop_indices, ks):
            quarter, i = cols[k]; a = quarter * math.pi / 2 - (math.pi / 4 if i == 0 else 0); normals[l] = (math.cos(a), math.sin(a), 0)
    me.normals_split_custom_set(normals)
    o = bpy.data.objects.new('leg', me); bpy.context.collection.objects.link(o)
    me.materials.append(material('wood')); me.materials.append(material('joint'))
    return o

reset()
finish('table_leg', [build()], 3000, distance=0.3)
