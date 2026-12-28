"""The legs of the wooden mannequin, who always sits: both in one object, `legs`, whose origin is between the hips."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh
from mathutils.bvhtree import BVHTree

SKIN, JOINT, SHOE = range(3)
UP = Vector((0, 0, 1))
FLOOR = -1.45
reset()
bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')

def loft(rings, mat, caps=True):
    """A closed skin over rings of points, all with the same number. The UVs run around along U and from ring to ring along V, 4 units long each."""
    n = len(rings[0]); vs = [[bm.verts.new(p) for p in r] for r in rings]; faces = []; v = 0
    for a, b in zip(range(len(rings)), range(1, len(rings))):
        step = sum((rings[b][i] - rings[a][i]).length for i in range(n)) / n / 4
        around = sum((rings[a][i] - rings[a][i - 1]).length + (rings[b][i] - rings[b][i - 1]).length for i in range(n)) / 8
        for i in range(n):
            j = (i + 1) % n; f = bm.faces.new((vs[a][i], vs[a][j], vs[b][j], vs[b][i])); faces.append(f)
            for l, at in zip(f.loops, ((i / n, 0), (i / n + 1 / n, 0), (i / n + 1 / n, 1), (i / n, 1))): l[uv].uv = (at[0] * around, v + at[1] * step)
        v += step
    for r in (vs[0], vs[-1]) if caps else ():
        f = bm.faces.new(r); faces.append(f); mid = sum((x.co for x in r), Vector()) / n; side = (r[0].co - mid).normalized(); other = (r[n // 4].co - mid).normalized()
        for l in f.loops: d = l.vert.co - mid; l[uv].uv = (d.dot(side) / 4, d.dot(other) / 4)
    for f in faces: f.material_index = mat; f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=faces); return faces

def turned(at, axis, profile, mat, n=12, bow=Vector()):
    """Turned on a lathe: `profile` has (distance along the axis, radius, part of `bow` it is shifted by)."""
    axis = axis.normalized(); s = axis.cross(UP if abs(axis.z) < 0.7 else Vector((0, 1, 0))).normalized(); t = axis.cross(s)
    loft([[at + axis * p[0] + bow * (p[2] if len(p) > 2 else 0) + (s * math.cos(a) + t * math.sin(a)) * p[1] for a in (math.tau * (i + 0.5) / n for i in range(n))] for p in profile], mat)

def ball(at, axis, r, mat, n=12, rings=7):
    turned(at, axis, [(-r * math.cos(a), r * math.sin(a)) for a in (math.pi * (i + 0.5) / rings for i in range(rings))], mat, n)

def shoe(ankle, ahead, side):
    """A clog: a wooden sole, a rounded upper that rises to a rolled rim around the ankle, and a strap with a button. `side` is -1 for the left foot."""
    out = Vector((ahead.y, -ahead.x, 0)) * side; floor = Vector((ankle.x, ankle.y, FLOOR)); n = 18
    place = lambda x, y, z: floor + out * x + ahead * y + UP * z
    def outline(i, grow=0.0):
        # An egg from heel to toe, widest at the ball of the foot; the inner side is straighter.
        a = math.tau * i / n; c, s = math.cos(a), math.sin(a); y = 0.1 + 0.2 * c
        w = 0.079 + 0.013 * math.sin((y + 0.02) / 0.3 * math.pi / 2) if y > -0.02 else 0.079
        x = math.copysign(abs(s) ** 0.8, s) * w - 0.012 * max(0, c) ** 2
        d = Vector((s, c)) * grow; return Vector((x + d.x, y + d.y))
    # The sole, with rounded edges. It is a little wider than the upper, and a groove sets it off.
    loft([[place(*outline(i, g), z) for i in range(n)] for g, z in ((-0.006, 0), (0.004, 0.006), (0.004, 0.028), (-0.004, 0.034))], JOINT)
    # The upper: from the outline to the rim, first steeply up around the edge, then along the instep.
    rows = []
    for s in (0, 0.08, 0.25, 0.55, 1):
        row = []
        for i in range(n):
            p = outline(i, -0.005); a = math.tau * i / n; c = Vector((math.sin(a), math.cos(a))) * 0.062; d = (c - p).length
            e = min(1, s * d / min(0.075, d)); q = p.lerp(c, s)
            row.append(place(q.x, q.y, 0.028 + 0.052 * math.sqrt(1 - (1 - e) ** 2) + 0.044 * s ** 1.6))
        rows.append(row)
    for r, z in ((0.069, 0.132), (0.063, 0.142), (0.052, 0.14), (0.044, 0.122)):
        rows.append([place(math.sin(a) * r, math.cos(a) * r, z) for a in (math.tau * i / n for i in range(n))])
    upper = loft(rows, SHOE)
    # The strap over the instep lies on the upper, wherever that is.
    points = []; polygons = []
    for f in upper: polygons.append(range(len(points), len(points) + len(f.verts))); points += [v.co.copy() for v in f.verts]
    tree = BVHTree.FromPolygons(points, [list(p) for p in polygons])
    def on(a, y, lift):
        mid = place(0, y, 0.04); d = out * math.sin(a) + UP * math.cos(a); hit = tree.ray_cast(mid, d)[0]; return hit + d * lift
    arc = [math.radians(-76 + 152 * i / 8) for i in range(9)]
    loft([[on(a, 0.098, -0.006), on(a, 0.101, 0.008), on(a, 0.137, 0.008), on(a, 0.14, -0.006)] for a in arc], SHOE)
    # Its button, on the outside.
    a = math.radians(48); at = on(a, 0.119, 0.004); normal = (out * math.sin(a) + UP * math.cos(a))
    turned(at, normal, ((0, 0.016), (0.009, 0.013)), JOINT, 8)

for side, forward in ((-1, 0.0), (1, 0.08)):
    hip = Vector((side * 0.16, 0.03, 0)); knee = Vector((side * 0.3, 0.75, 0)); ankle = Vector((side * 0.3, 0.72 + forward, -1.3))
    ahead = (knee - hip).normalized(); hinge = Vector((ahead.y, -ahead.x, 0)); down = ankle - knee
    ball(hip, hinge, 0.09, JOINT, 12, 6)
    # Thigh: a cuff at the hip, a slight swell, and a bead that holds the knee.
    turned(hip, ahead, ((0.06, 0.044), (0.083, 0.058), (0.102, 0.058), (0.122, 0.051), (0.24, 0.066), (0.4, 0.073), (0.628, 0.05), (0.638, 0.059), (0.66, 0.059), (0.69, 0.045)), SKIN)
    # Knee: a ball turned around its hinge, with a groove in the middle and a peg that shows at both sides.
    half = [(0.005, 0.065), (0.013, 0.077), (0.042, 0.066), (0.066, 0.038), (0.069, 0.022), (0.084, 0.019)]
    turned(knee, hinge, [(-x, r) for x, r in reversed(half)] + half, JOINT)
    # Shin: a cuff under the knee, a calf that lies a little to the back, and a thin end with a bead.
    turned(knee, down, ((0.05, 0.042), (0.068, 0.057), (0.088, 0.057), (0.112, 0.047, 0.1), (0.24, 0.058, 0.8), (0.4, 0.064, 1), (0.62, 0.055, 0.7), (0.9, 0.041, 0.2), (1.2, 0.034), (1.21, 0.043), (1.262, 0.034)), SKIN, bow=ahead * -0.014)
    ball(ankle, hinge, 0.05, JOINT, 12, 5)
    shoe(ankle, ahead, side)

bm.normal_update()
for e in bm.edges:
    if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(50): e.smooth = False
open_edges = sum(len(e.link_faces) != 2 for e in bm.edges); print('OPEN EDGES', open_edges)
me = bpy.data.meshes.new('legs'); bm.to_mesh(me); bm.free()
for m in ('skin', 'joint', 'shoe'): me.materials.append(material(m))
legs = bpy.data.objects.new('legs', me); bpy.context.scene.collection.objects.link(legs)
finish('leg', [legs], 3200, ao=0.5)
