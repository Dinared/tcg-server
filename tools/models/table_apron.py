"""The wooden frame under the table top, between the legs: `apron` and `stretcher` are stretched along X by the game, `bracket` and `stretcher_knob` are repeated."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

UV = 0.25  # 1 UV unit is 4 units long, with the grain along V

def tube(bm, rings, along, closed_ends=False, slots=None):
    """Joins rings of points (Blender coordinates, all with as many points) to a skin, normals out. `along` is the length at each ring, for V; U goes around."""
    uv = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap'); n = len(rings[0]); vs = [[bm.verts.new(p) for p in r] for r in rings]
    longest = max(rings, key=lambda r: sum((r[i] - r[i - 1]).length for i in range(n)))
    around = [0]
    for i in range(n): around.append(around[-1] + (longest[(i + 1) % n] - longest[i]).length)
    faces = []; out = 0
    for i in range(len(rings) - 1):
        mid = sum(rings[i] + rings[i + 1], Vector()) / (2 * n)
        for j in range(n):
            k = (j + 1) % n; f = bm.faces.new((vs[i][j], vs[i][k], vs[i + 1][k], vs[i + 1][j])); faces.append(f)
            for l, (a, b) in zip(f.loops, ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j))): l[uv].uv = (around[b] * UV, along[a] * UV)
            f.material_index = slots[i] if slots else 0; f.normal_update(); out += f.normal.dot(f.calc_center_median() - mid) * f.calc_area()
    if closed_ends:
        for r, a, order in ((vs[0], along[0], -1), (vs[-1], along[-1], 1)):
            f = bm.faces.new(r[::order]); faces.append(f); c = sum((v.co for v in r), Vector()) / n
            for l in f.loops: l[uv].uv = ((l.vert.co - c).x * UV, (a + (l.vert.co - c).z) * UV)
    if out < 0: bmesh.ops.reverse_faces(bm, faces=faces)

def build(name, bm, materials=('wood',), angle=38):
    """The object, smooth except at edges sharper than `angle`."""
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    for m in materials: me.materials.append(material(m))
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(angle)); return o

def apron():
    """A board with a quirk and a round bead along the lower edge, on both sides. Only its two ends have corners, so that it can be stretched."""
    side = [(0.046, 0), (0.046, -0.205), (0.038, -0.213), (0.038, -0.222)]                                                     # plain face, then a groove
    side += [(0.038 + 0.022 * math.sin(math.radians(a)), -0.256 + 0.034 * math.cos(math.radians(a))) for a in (30, 60, 90, 120, 150)]  # the bead
    side += [(0.040, -0.292), (0.032, -0.3)]                                                                                  # a small foot
    outline = side + [(-z, y) for z, y in reversed(side)]
    bm = bmesh.new(); tube(bm, [[Vector((x, -z, y)) for z, y in outline] for x in (-0.5, 0.5)], (-0.5, 0.5)); return build('apron', bm)

def stretcher():
    """A round bar."""
    bm = bmesh.new(); tube(bm, [[Vector((x, 0.055 * math.cos(a), 0.055 * math.sin(a))) for a in (math.tau * i / 16 for i in range(16))] for x in (-0.5, 0.5)], (-0.5, 0.5))
    return build('stretcher', bm)

def knob():
    """Turned like a spindle: from each end a collar, a neck, a swelling vase, and in the middle a ring of lighter wood. Its ends vanish in the stretcher."""
    half = [(0.25, 0.050), (0.247, 0.066), (0.236, 0.076), (0.222, 0.076), (0.211, 0.066), (0.208, 0.060),    # collar
            (0.180, 0.061), (0.150, 0.071), (0.115, 0.090), (0.082, 0.104), (0.058, 0.106), (0.042, 0.097),   # neck and vase
            (0.036, 0.097), (0.030, 0.117), (0.014, 0.129)]                                                    # the ring
    profile = [(-x, r) for x, r in half] + half[::-1]; n = 18; ring = len(half) - 3
    along = [0]
    for a, b in zip(profile, profile[1:]): along.append(along[-1] + math.dist(a, b))
    slots = [1 if ring <= i < len(profile) - 1 - ring else 0 for i in range(len(profile) - 1)]
    bm = bmesh.new(); tube(bm, [[Vector((x, r * math.cos(a), r * math.sin(a))) for a in (math.tau * i / n for i in range(n))] for x, r in profile], along, slots=slots)
    return build('stretcher_knob', bm, ('wood', 'joint'))

def bezier(a, b, c, d, n):
    return [a * (1 - t) ** 3 + b * 3 * t * (1 - t) ** 2 + c * 3 * t * t * (1 - t) + d * t ** 3 for t in (i / n for i in range(n + 1))]

def bracket():
    """A C-scroll that springs from the leg to the apron, and behind it a thinner web that is cut out. In 2D first: x to the right, y up."""
    T = 0.019; W = 0.05; E = 0.045                                                # half the thickness and half the width of the scroll
    low, top = Vector((T, -0.332)), Vector((0.382, -T)); k = 0.36
    arc = bezier(low, low + Vector((0, 0.313 * k)), top - Vector((0.363 * k, 0)), top, 12)

    # The scroll: the arc, and at both ends a curl into the open that gets tighter and thinner.
    def curl(start, heading, turn):
        """From `start` in direction `heading` (degrees), turning by `turn` degrees at each step."""
        pts = []; p = start.copy(); h = heading
        for i in range(11):
            r = 0.049 - 0.0024 * i; step = 2 * r * math.sin(math.radians(abs(turn) / 2)); h += turn / 2
            p = p + Vector((math.cos(math.radians(h)), math.sin(math.radians(h)))) * step; h += turn / 2; pts.append((p.copy(), T - 0.0008 * (i + 1)))
        return pts
    line = curl(low, -90, 30)[::-1] + [(p, T) for p in arc] + curl(top, 0, -30)
    rings = []; along = []; length = 0
    for i, (p, t) in enumerate(line):
        d = (line[min(i + 1, len(line) - 1)][0] - line[max(i - 1, 0)][0]).normalized(); side = Vector((-d.y, d.x)); length += (p - line[i - 1][0]).length if i else 0; b = 0.008
        rings.append([Vector((q.x, z, q.y)) for q, z in ((p + side * s, z) for s, z in ((t - b, W), (t, W - b), (t, b - W), (t - b, -W), (b - t, -W), (-t, b - W), (-t, W - b), (b - t, W)))]); along.append(length)
    bm = bmesh.new(); tube(bm, rings, along, closed_ends=True)

    # The eyes of the scrolls: pins that fill the middle of each curl, a little lower than the scroll, so that it stands out like carving.
    for end in (line[:11], line[-11:][::-1]):
        c = sum((p for p, _ in end[:10]), Vector((0, 0))) / 10; pin = []
        for z, r in ((-E, 0.018), (0.007 - E, 0.031), (E - 0.007, 0.031), (E, 0.018)): pin.append([Vector((c.x + r * math.cos(a), z, c.y + r * math.sin(a))) for a in (math.tau * i / 12 for i in range(12))])
        tube(bm, pin, (-E, 0.007 - E, E - 0.007, E), closed_ends=True)

    # The web: strips along the leg and the apron, whose inner corner is round. Its curved side hides in the scroll.
    outer = [Vector((0, 0)), Vector((0, low.y))] + arc[1:-1] + [Vector((top.x, 0))]
    S = 0.036; inner = []
    for i in range(1, len(arc) - 1):
        d = (arc[i + 1] - arc[i - 1]).normalized(); q = arc[i] + Vector((-d.y, d.x)) * (T - 0.004)
        if q.x > S + 0.012 and q.y < -S - 0.012: inner.append(q)
    first, last = inner[0], inner[-1]; R = 0.05
    inner += [Vector((last.x, -S))] + [Vector((S + R - R * math.sin(a), -S - R + R * math.cos(a))) for a in (math.pi / 2 * i / 5 for i in range(6))] + [Vector((S, first.y))]
    cu = bpy.data.curves.new('web', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; b = 0.007; cu.bevel_depth = b; cu.offset = -b; cu.extrude = 0.034 - b; cu.bevel_resolution = 0
    for pts in (outer, inner):
        s = cu.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = True
        for p, q in zip(s.points, pts): p.co = (q.x, q.y, 0, 1)
    tmp = bpy.data.objects.new('web', cu); bpy.context.scene.collection.objects.link(tmp); me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(tmp)
    web = bmesh.new(); web.from_mesh(me); bmesh.ops.remove_doubles(web, verts=web.verts, dist=1e-5)
    for v in web.verts: v.co = Vector((v.co.x, -v.co.z, v.co.y))
    bmesh.ops.recalc_face_normals(web, faces=web.faces); uv = web.loops.layers.uv.get('UVMap') or web.loops.layers.uv.new('UVMap'); g = Vector((0.75, 0, 0.66)).normalized(); h = Vector((-g.z, 0, g.x))
    for f in web.faces:                                                    # the grain goes along the scroll
        for l in f.loops: c = l.vert.co; l[uv].uv = ((c.dot(h) + (c.y if abs(f.normal.y) < 0.7 else 0)) * UV, c.dot(g) * UV)
    print('web is closed:', all(e.is_manifold for e in web.edges)); web.to_mesh(me); web.free(); bm.from_mesh(me)
    return build('bracket', bm)

reset()
parts = [apron(), bracket(), stretcher(), knob()]
if 'preview' in sys.argv:                                                  # as in the table; `only NAME` shows one part
    if 'only' in sys.argv:
        for o in parts: o.hide_render = o.name != sys.argv[-1]
        parts = [o for o in parts if not o.hide_render]
    else: parts[1].location = (-0.5, 0, -0.3); parts[2].location = parts[3].location = (0, 0, -0.85)
finish('table_apron', parts, 2200)
