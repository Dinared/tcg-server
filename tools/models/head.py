"""The head of a mannequin and the paper mask it wears, tied on with a string. Everything has its origin at the centre of the head, which looks to the game's +Z."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils.bvhtree import BVHTree

PI = math.pi
THICK = 0.012   # of the sheet
ROUND = 0.135   # the corners of the sheet
CORD = 0.0115   # radius of the string
def G(x, y, z): return Vector((x, -z, y))   # from the game's axes to Blender's

class Shape:
    """Collects corners, faces, UVs and materials for one object."""
    def __init__(self): self.v = []; self.f = []; self.uv = []; self.m = []
    def grid(self, rows, uv, mat=0, around=False):
        """Quads between rows of points; a row of one point is a tip. `around` closes each row. Seen from outside, points go anticlockwise and rows upwards."""
        at = []
        for r in rows: at.append(range(len(self.v), len(self.v) + len(r))); self.v += r
        n = max(len(r) for r in rows)
        for j in range(len(rows) - 1):
            for i in range(n if around else n - 1):
                q = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]; ids = []; uvs = []
                for (b, a) in q:
                    k = at[b][a % len(at[b])]
                    if k not in ids: ids.append(k); uvs.append(uv(a, b))
                self.f.append(ids); self.uv.append(uvs); self.m.append(mat)
    def tube(self, path, normals, r, sides, caps=True):
        """A string along a path. The normals point away from the head."""
        rows = []; long = [0]
        for i, p in enumerate(path):
            t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); n = (normals[i] - t * normals[i].dot(t)).normalized(); b = t.cross(n)
            rows.append([p + (n * math.cos(a) + b * math.sin(a)) * r for a in (k / sides * 2 * PI for k in range(sides))])
            if i: long.append(long[-1] + (p - path[i - 1]).length)
        if caps: rows = [[path[0]]] + rows + [[path[-1]]]; long = [0] + long + [long[-1]]
        self.grid(rows, lambda a, b: (a / sides * 0.02, long[b] / 4), around=True)
    def blob(self, c, x, y, z, cols, rings, mat=0):
        """A ball squeezed along three axes, of which z is its pole."""
        rows = [[c - z]] + [[c + (x * math.cos(a) + y * math.sin(a)) * math.sin(t) - z * math.cos(t) for a in (i / cols * 2 * PI for i in range(cols))] for t in (j / rings * PI for j in range(1, rings))] + [[c + z]]
        self.grid(rows, lambda a, b: (a / cols * x.length * 1.5, b / rings * x.length), mat, True)
    def object(self, name, mats):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); layer = me.uv_layers.new(name='UVMap')
        for p, uvs, m in zip(me.polygons, self.uv, self.m):
            p.material_index = m; p.use_smooth = True
            for l, c in zip(p.loop_indices, uvs): layer.data[l].uv = c
        for m in mats: me.materials.append(material(m))
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.validate(); return o

reset()

# --- The head: an egg, a little narrower at the chin, flatter in the face and receding at the nape.
def egg(nx, ny, nz):
    low = max(0, -ny)
    x = 0.283 * nx * (1 - 0.26 * low ** 1.4)
    z = nz * (0.30 * (1 - 0.1 * low ** 2) if nz > 0 else 0.326 * (1 - 0.34 * low ** 1.5))
    return G(x, ny * (0.33 if ny > 0 else 0.345), z + 0.02 * low ** 2)
head = Shape(); COLS, RINGS = 32, 18
rows = [[egg(0, -1, 0)]] + [[egg(math.sin(t) * math.cos(a), -math.cos(t), -math.sin(t) * math.sin(a)) for a in (i / COLS * 2 * PI for i in range(COLS))] for t in (j / RINGS * PI for j in range(1, RINGS))] + [[egg(0, 1, 0)]]
head.grid(rows, lambda a, b: (a / COLS * 0.5, b / RINGS * 0.26), 0, True)
# Ears: low flat buttons of wood, which the string runs over.
ears = [Shape(), Shape()]
for s, e in zip((-1, 1), ears): e.blob(G(s * 0.274, -0.005, -0.015), G(0, 0.078, -0.012), G(0, s * 0.008, s * 0.052), G(s * 0.03, 0, 0), 14, 6)
# The joint for the neck, below and a little behind: a collar set into the head, and a ball in it.
axis = G(0, -0.95, -0.31).normalized(); side = G(1, 0, 0); up = side.cross(axis); base = G(0, -0.265, -0.05); N = 16
profile = [(0.0, 0), (0.118, 0), (0.122, 0.044), (0.112, 0.06), (0.082, 0.063), (0.088, 0.085), (0.077, 0.118), (0.045, 0.142), (0, 0.15)]
rows = [[base + axis * h + (side * math.cos(a) + up * math.sin(a)) * r for a in (i / N * 2 * PI for i in range(N if r else 1))] for r, h in profile]
joint = Shape(); joint.grid(rows, lambda a, b: (a / N * 0.2, b * 0.01), 1, True)
# Joined into one skin: corners hidden inside another piece would be baked black and stain what is around them.
solid = Shape()
for part in (head, *ears, joint): solid.f += [[i + len(solid.v) for i in f] for f in part.f]; solid.v += part.v
head_o = head.object('head', ['skin', 'joint'])
for part in (*ears, joint):
    tool = part.object('tool', ['skin', 'joint']); m = head_o.modifiers.new('join', 'BOOLEAN'); m.operation = 'UNION'; m.solver = 'EXACT'; m.object = tool
    bpy.context.view_layer.objects.active = head_o; bpy.ops.object.modifier_apply(modifier='join'); bpy.data.objects.remove(tool)
# Slivers along the seams would show as creases.
import bmesh
bm = bmesh.new(); bm.from_mesh(head_o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.013); bm.to_mesh(head_o.data); bm.free()
head_o.data.set_sharp_from_angle(angle=math.radians(38))

# --- The mask: a sheet bent around the face. Each column of points reaches as far up and down as the round corners let it.
def sheet(x, y):
    """How far in front the paper is. The lower edge curls forward a little, the upper one back."""
    e = max(0, abs(y) - 0.2) / 0.3
    return 0.37 - 0.42 * x * x + (0.022 if y < 0 else -0.012) * e * e
def tall(x): d = max(0, abs(x) - (0.5 - ROUND)); return 0.5 - ROUND + math.sqrt(max(0, ROUND ** 2 - d * d))
corner = [0.5 - ROUND + ROUND * math.cos(k * PI / 10) for k in range(5)]
xs = [-x for x in corner] + [-0.365 + 0.073 * i for i in range(11)] + corner[::-1]
ts = [-1, -0.82, -0.6, 0, 0.6, 0.82, 1]
flat = [[(x, t * tall(x)) for x in xs] for t in ts]
picture = lambda a, b: (flat[b][a][0] + 0.5, flat[b][a][1] + 0.5)
mask = Shape(); mask.grid([[G(x, y, sheet(x, y)) for x, y in r] for r in flat], picture)
mask_o = mask.object('mask', ['face'])

# --- Its back, the rim, and a narrow lip just behind the edge of the front, so that nobody looks through where the picture ends before the sheet does.
back = Shape()
back.grid([[G(x, y, sheet(x, y) - THICK) for x, y in r[::-1]] for r in flat], lambda a, b: picture(len(xs) - 1 - a, b))
rim = flat[0] + [r[-1] for r in flat[1:-1]] + flat[-1][::-1] + [r[0] for r in flat[-2:0:-1]]
around = lambda k, z: [G(x * k, y * k, sheet(x, y) - z) for x, y in rim]
rim_uv = lambda a, b: (rim[a % len(rim)][0] + 0.5, rim[a % len(rim)][1] + 0.5)
back.grid([around(1, THICK), around(1, 0.001)], rim_uv, 0, True)
lip = [around(1, 0.001), [G(x * 0.95, y * 0.95, sheet(x * 0.95, y * 0.95) - 0.004) for x, y in rim]]
back.grid(lip, rim_uv, 0, True)
back_o = back.object('mask_back', ['paper'])

# --- The string. It lies in a plane that rises to the back, and is pulled tight around the head: the convex outline of the head and the two holes.
bvh = BVHTree.FromPolygons(solid.v, solid.f)
HOLE = 0.445; hy = 0.02; hz = sheet(HOLE, hy) - THICK - 0.012; rise = 0.14
def plane(x, z): return G(x, hy + (hz - z) * rise / (hz + 0.33), z)
def on(d, off):
    """The outermost point of the head in a direction, and `off` further out."""
    d = d.normalized(); p, n, _, _ = bvh.ray_cast(d * 2, -d); return p + n * off, n
pts = [(HOLE, hz), (-HOLE, hz)]
for i in range(360):
    d = plane(math.cos(i * PI / 180), math.sin(i * PI / 180) ) - plane(0, 0); o = plane(0, 0)
    d.normalize(); hit = bvh.ray_cast(o + d * 2, -d)[0] + d * CORD * 1.05
    pts.append((hit.x, -hit.y))
def hull(p):
    p = sorted(set(p)); out = []
    for q in (p, p[::-1]):
        h = []
        for c in q:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (c[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (c[0] - h[-2][0]) <= 0: h.pop()
            h.append(c)
        out += h[:-1]
    return out
h = hull(pts); i = h.index((-HOLE, hz)); h = h[i:] + h[:i]; h = h[:h.index((HOLE, hz)) + 1]   # from one hole behind the head to the other
line = [plane(*p) for p in h]; far = [0]
for a, b in zip(line, line[1:]): far.append(far[-1] + (b - a).length)
def along(s):
    k = next((k for k in range(1, len(far)) if far[k] >= s), len(far) - 1); return line[k - 1].lerp(line[k], (s - far[k - 1]) / (far[k] - far[k - 1]))
# Few points where it hangs free, many around the head.
free = 0.2; M = 26
path = [line[0]] + [along(free + (far[-1] - 2 * free) * i / M) for i in range(M + 1)] + [line[-1]]
string = Shape(); string.tube(path, [Vector((p.x, p.y, 0)) for p in path], CORD, 6)
# Knots behind the holes keep it from slipping out. They touch the back of the mask and end before its front.
for s in (-1, 1): string.blob(G(s * HOLE, hy, hz - 0.006), G(0.021, 0, 0), G(0, 0.021, 0), G(0, 0, 0.017), 8, 4)
# The bow at the back of the head, above where a stretched neck comes in: two loops, two ends, and a knot.
mid = along(far[-1] / 2); my = mid.z
def lay(shape, off): 
    got = [on(G(x, my + y, -0.32), o) for (x, y), o in zip(shape, off)]; return [p for p, _ in got], [n for _, n in got]
for s in (-1, 1):
    loop = [(s * (0.008 + 0.118 * math.sin(a / 2) ** 1.3), 0.012 * math.sin(a / 2) - 0.036 * math.sin(a) * math.sin(a / 2) - 0.02 * math.sin(a / 2) ** 2) for a in (k / 14 * 2 * PI for k in range(15))]
    string.tube(*lay(loop, [CORD * (1 + 1.4 * math.sin(k / 14 * PI)) for k in range(15)]), CORD * 0.9, 5)
    end = [(s * 0.004, 0), (s * 0.022, -0.035), (s * 0.034, -0.07), (s * 0.052, -0.103), (s * 0.075, -0.128)]
    string.tube(*lay(end, [CORD * 1.6, CORD * 1.1, CORD, CORD, CORD]), CORD * 0.9, 5)
c, n = on(G(0, my, -0.32), 0.016); string.blob(c, G(0.03, 0, 0), n.cross(G(1, 0, 0)) * 0.025, n * 0.021, 10, 6)
string_o = string.object('string', ['cord'])

# How deep the string cuts into the head, at worst, and how far out the head is.
def sdf(p): q, n, _, d = bvh.find_nearest(p); return d if (p - q).dot(n) > 0 else -d
print('CHECK string axis to head, least:', round(min(sdf(p) for p in path), 4), 'of', CORD, '| head sticks out to', round(max(v.length for v in head.v if v.z > -0.1), 4), '| open edges of the head', sum(1 for n in __import__('collections').Counter(k for p in head_o.data.polygons for k in p.edge_keys).values() if n != 2))
finish('head', [head_o, mask_o, back_o, string_o], 3200)
c = mask_o.data.color_attributes['Color']; print('CHECK darkest corner of the mask', round(min(x.color[0] for x in c.data), 3))
