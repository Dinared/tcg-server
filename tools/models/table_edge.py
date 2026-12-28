"""The rim of the table top: `edge`, a straight piece that the game stretches along X, and `corner`, the same profile turned a quarter around the Y axis."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

RADIUS = 0.3   # of the corner, and how far the pieces reach inward
STEPS = 16     # around the corner
WOOD, INLAY = 0, 1

# The profile, from the inner end of the top, over the outer side, to the inner end of the underside. Points are (distance inward from the outer side, height).
# Each piece is (points, normals, material); where two pieces meet with different normals there is a sharp edge.
def line(a, b, mat=WOOD):
    dx, dy = b[0] - a[0], b[1] - a[1]; n = math.hypot(dx, dy)
    return [a, b], [(dy / n, -dx / n)] * 2, mat     # to the outside of the way the profile runs

def arc(centre, r, start, end, steps, hollow=False):
    """Part of a circle. Degrees: 90 is up, 180 is the outer side. The normals of a hollow one point to its centre."""
    around = [math.radians(start + (end - start) * i / steps) for i in range(steps + 1)]
    dirs = [(round(math.cos(a), 9), round(math.sin(a), 9)) for a in around]; s = -1 if hollow else 1
    return [(centre[0] + r * x, centre[1] + r * y) for x, y in dirs], [(s * x, s * y) for x, y in dirs], WOOD

PROFILE = [
    line((0.3, -0.03), (0.2, -0.03)),                  # the flat top, where cards lie
    line((0.2, -0.03), (0.16, -0.03), INLAY),          # the inlay, flush with it
    line((0.16, -0.03), (0.065, -0.03)),
    arc((0.065, -0.095), 0.065, 90, 270, 12),          # the round lip
    line((0.065, -0.16), (0.095, -0.16)),              # the groove: its roof, its back and its floor
    line((0.095, -0.16), (0.095, -0.185)),
    line((0.095, -0.185), (0.06, -0.185)),
    arc((0.06, -0.205), 0.02, 90, 270, 6),             # a small bead
    line((0.06, -0.225), (0.07, -0.225)),
    arc((0.07, -0.305), 0.08, 90, 0, 7, hollow=True),  # an ogee: a cove that goes inward ...
    line((0.15, -0.305), (0.15, -0.315)),
    arc((0.215, -0.315), 0.065, 180, 270, 6),          # ... and swells into a round
    line((0.215, -0.38), (0.3, -0.38)),                # the underside
]

def sweep(name, columns):
    """Puts the profile at each column, (place, direction, V): place(d, y) gives a point and direction(d, y) a normal, both in coordinates of the game."""
    verts, index, faces = [], {}, []
    def vertex(p):
        p = (p[0], -p[2], p[1]); key = tuple(round(c, 6) for c in p)     # from the game to Blender
        if key not in index: index[key] = len(verts); verts.append(p)
        return index[key]
    length = 0
    for points, normals, mat in PROFILE:
        for (a, b), (na, nb) in zip(zip(points, points[1:]), zip(normals, normals[1:])):
            u0, u1 = length / 4, (length + math.dist(a, b)) / 4; length += math.dist(a, b)
            for (place, turn, v0), (place2, turn2, v1) in zip(columns, columns[1:]):
                quad = [(vertex(f(*p)), g(*n), (u, v)) for f, g, p, n, u, v in ((place, turn, a, na, u0, v0), (place, turn, b, nb, u1, v0), (place2, turn2, b, nb, u1, v1), (place2, turn2, a, na, u0, v1))]
                for tri in ((quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])):
                    if len({c[0] for c in tri}) < 3: continue            # at the axis of the corner a quad is only one triangle
                    p, q, r = (Vector(verts[c[0]]) for c in tri); out = Vector((0, 0, 0))
                    for c in tri: out += Vector((c[1][0], -c[1][2], c[1][1]))
                    faces.append((tri if (q - p).cross(r - p).dot(out) > 0 else tri[::-1], mat))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], [[c[0] for c in f] for f, _ in faces])
    me.materials.append(material('wood')); me.materials.append(material('joint'))
    uv = me.uv_layers.new(name='UVMap'); normals = []
    for poly, (f, mat) in zip(me.polygons, faces):
        poly.material_index = mat; poly.use_smooth = True
        for l, c in zip(poly.loop_indices, f): uv.data[l].uv = c[2]; normals.append((c[1][0], -c[1][2], c[1][1]))
    me.normals_split_custom_set(normals)       # exact ones, so that the light runs on from the edge into the corner
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def straight(x):
    return lambda d, y: (x, y, -d), lambda d, y: (0, y, -d), x / 4

def turned(i):
    c, s = [(1, 0), (0, 1)][i // STEPS] if i % STEPS == 0 else (math.cos(math.pi / 2 * i / STEPS), math.sin(math.pi / 2 * i / STEPS))
    return lambda d, y: ((RADIUS - d) * c, y, (RADIUS - d) * s), lambda d, y: (-d * c, y, -d * s), RADIUS * math.pi / 2 * i / STEPS / 4

reset()
edge = sweep('edge', [straight(-0.5), straight(0.5)])
corner = sweep('corner', [turned(i) for i in range(STEPS + 1)])
finish('table_edge', [edge, corner], 1800)

# The open ends let light into the groove, which on the table are closed by the next piece. So every column gets the shadows of the middle of the corner, and nothing
# shows where the pieces meet. U tells the place on the profile. finish() has written the file already, so write it again (its previews are without this).
shade, middle = {}, RADIUS * math.pi / 4 / 4
key = lambda uv: round(uv.x * 4, 4)
for l in corner.data.loops:
    uv = corner.data.uv_layers[0].data[l.index].uv
    if abs(uv.y - middle) < 1e-5: shade[key(uv)] = corner.data.color_attributes['Color'].data[l.index].color[0]
for o in (edge, corner):
    for l in o.data.loops: v = shade[key(o.data.uv_layers[0].data[l.index].uv)]; o.data.color_attributes['Color'].data[l.index].color = (v, v, v, 1)
if '--' not in sys.argv:
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'table_edge.glb'), export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
