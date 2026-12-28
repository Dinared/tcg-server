"""The body of the wooden mannequin between the hips and the neck: pelvis, spine, chest and collar."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

SKIN, JOINT = 0, 1
UV = 4  # units of length for one unit of UV, as for the wood
SPINE_BALL = Vector((0, 0.05, 1.505))  # from the hips, on the axis the chest turns around
CHEST = Vector((0, 0.05, 1.93))        # from the hips

def loft(bm, rings, mats, flip=False):
    """Skins closed rings with the same number of points, listed from bottom to top and each counterclockwise from above, and closes both ends.
    `mats` has the material of each band between two rings. A ring of one point is a pole."""
    uv = bm.loops.layers.uv.verify(); verts = [[bm.verts.new(p) for p in r] for r in rings]; n = max(map(len, rings))
    centre = [sum(r, Vector()) / len(r) for r in rings]; around = max(sum((r[i] - r[i - 1]).length for i in range(len(r))) for r in rings) / UV
    along = [0.0]
    for a, b in zip(rings, rings[1:]): along.append(along[-1] + max((a[i % len(a)] - b[i % len(b)]).length for i in range(n)) / UV)
    def face(corners, mat):
        f = bm.faces.new([c[0] for c in (reversed(corners) if flip else corners)]); f.material_index = mat; f.smooth = True
        for l, c in zip(f.loops, reversed(corners) if flip else corners): l[uv].uv = c[1]
    for k in range(len(rings) - 1):
        a, b = verts[k], verts[k + 1]
        for i in range(n):
            j = i + 1; u, w = i / n * around, j / n * around; q = []
            q.append((a[i % len(a)], (u, along[k])))
            if len(a) > 1: q.append((a[j % n], (w, along[k])))
            q.append((b[j % len(b)], (w, along[k + 1])))
            if len(b) > 1: q.append((b[i], (u, along[k + 1])))
            face(q, mats[k])
    for r, vs, up, mat in ((rings[0], verts[0], False, mats[0]), (rings[-1], verts[-1], True, mats[-1])):
        if len(r) > 1:
            q = [(v, (p.x / UV, p.y / UV)) for v, p in zip(vs, r)]; face(q if up else q[::-1], mat)

def turned(bm, start, axis, profile, mats, sides=16):
    """A piece from the lathe. `profile` is a list of (distance along the axis, radius); radius 0 is a pole."""
    q = Vector(axis).normalized().to_track_quat('Z', 'Y'); start = Vector(start)
    loft(bm, [[start + q @ Vector((r * math.cos(i / sides * math.tau), r * math.sin(i / sides * math.tau), h)) for i in range(sides if r else 1)] for h, r in profile], mats)

def arc(c, r, a, b, n):
    """Points of a circle around `c` on the axis, for a profile; degrees from the front pole."""
    return [(c + r * math.cos(math.radians(t)), max(0, r * math.sin(math.radians(t))) if t not in (0, 180) else 0) for t in (a + (b - a) * i / n for i in range(n + 1))]

def cup(bm, centre, axis, ball, thick, sides, lip=100, foot=None):
    """A bowl that holds a ball from behind and opens towards `axis`. Its inside is dark. `foot` is a (distance, radius) behind it, where it widens into the body."""
    outer = [foot] + arc(0, ball + thick, 138, lip + 4, 2) if foot else arc(0, ball + thick, 180, lip + 4, 3); inner = arc(0, ball + 0.004, lip, 180, 3)
    edge = (outer[-1][0] + 0.007, (outer[-1][1] + inner[0][1]) / 2 + 0.003)  # a soft lip
    profile = outer + [edge] + inner; turned(bm, centre, axis, profile, [SKIN] * 4 + [JOINT] * (len(profile) - 5), sides)

def through(keys, z):
    """A smooth curve through rows of (z, values...)."""
    i = max(0, min(len(keys) - 2, sum(k[0] <= z for k in keys) - 1)); a, b = keys[i], keys[i + 1]; h = b[0] - a[0]; t = (z - a[0]) / h; out = []
    def slope(j, c): p, q = keys[max(0, j - 1)], keys[min(len(keys) - 1, j + 1)]; return (q[c] - p[c]) / (q[0] - p[0])
    for c in range(1, len(a)):
        out.append(a[c] * (2 * t**3 - 3 * t**2 + 1) + b[c] * (3 * t**2 - 2 * t**3) + h * (slope(i, c) * (t**3 - 2 * t**2 + t) + slope(i + 1, c) * (t**3 - t**2)))
    return out

def oval(w, d, e, a):
    """A point of a rounded box in the plane: an ellipse for e = 2, squarer above."""
    c, s = math.cos(a), math.sin(a); k = (abs(c) ** e + abs(s) ** e) ** (-1 / e); return w * c * k, d * s * k

def made(name, bm, angle=40):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free(); me.materials.append(material('skin')); me.materials.append(material('joint'))
    me.set_sharp_from_angle(angle=math.radians(angle)); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def pelvis():
    bm = bmesh.new()
    # The block: narrow between the thighs, with a carved belt line, and drawn in to a round seat for the first ball of the spine.
    keys = [(-0.1, 0.1, 0.075, 2.3), (-0.08, 0.125, 0.095, 2.4), (0, 0.168, 0.118, 2.5), (0.06, 0.165, 0.115, 2.4), (0.12, 0.118, 0.095, 2.1), (0.17, 0.083, 0.083, 2)]
    rings = []
    for z, cut in ((-0.1, 0), (-0.08, 0), (-0.02, 0), (0.048, 0), (0.062, 0.011), (0.074, 0), (0.11, 0), (0.145, 0), (0.165, 0), (0.172, 0.012)):
        w, d, e = through(keys, min(z, 0.17)); rings.append([Vector((*oval(w - cut, d - cut, e, i / 20 * math.tau), z)) for i in range(20)])
    loft(bm, rings, [SKIN] * 9)
    # The sockets of the thighs open to the front and a little outwards, and are flat below, where the cushion is: outside at the bottom of the block, inside just above.
    block = len(bm.verts)
    for s in (-1, 1): cup(bm, (s * 0.16, 0, -0.03), (s * 0.5, 0.87, 0), 0.09, 0.013, 14, 98)
    bm.verts.ensure_lookup_table()
    for v in bm.verts[block:]: v.co.z = max(v.co.z, -0.1 if any(f.material_index == SKIN for f in v.link_faces) else -0.094)
    return made('pelvis', bm)

def spine():
    bm = bmesh.new()
    # Four balls in a light S, and between them three turned pieces that hold them in shallow cups. The lowest is the belly and the thickest.
    at = [Vector((0, 0, 0.19)), Vector((0, 0.028, 0.66)), Vector((0, 0.018, 1.1)), SPINE_BALL]; size = [0.078, 0.066, 0.066, 0.085]; belly = [0.076, 0.066, 0.06]
    for i, (p, r) in enumerate(zip(at, size)):
        axis = at[min(i + 1, 3)] - at[max(i - 1, 0)] if 0 < i < 3 else (0, 0, 1); last = i == 3
        turned(bm, p, axis, arc(0, r, 160, 0, 6) if last else arc(0, r, 140, 40, 4), [JOINT] * 6, 14 if last else 12)
    for i in range(3):
        a, b = at[i], at[i + 1]; long = (b - a).length; lo, hi = size[i], size[i + 1]; mid = belly[i]
        # From the cup below over a neck and a swelling to the cup above.
        profile = [(lo * 0.42, lo * 0.86), (lo * 0.42 + 0.012, lo * 0.98), (lo * 0.42 + 0.045, lo * 0.86), (lo * 0.42 + 0.085, 0.042), (long * 0.5 - 0.055, mid * 0.92), (long * 0.5, mid), (long * 0.5 + 0.055, mid * 0.92),
                   (long - hi * 0.42 - 0.085, 0.04), (long - hi * 0.42 - 0.045, min(hi, 0.07) * 0.86), (long - hi * 0.42 - 0.012, min(hi, 0.07) * 0.98), (long - hi * 0.42, min(hi, 0.07) * 0.86)]
        if i == 2: profile[-3:] = [(long - 0.105, 0.046), (long - 0.075, 0.06), (long - 0.062, 0.056)]  # slimmer, so that the ball under the chest shows
        turned(bm, a, b - a, profile, [SKIN] * 10, 12)
    return made('spine', bm, 50)

def chest():
    bm = bmesh.new(); ball = SPINE_BALL.z - CHEST.z
    # The rib cage: round at the bottom around the ball of the spine, wide and flat at the shoulders. Sizes are half of the width and of the depth.
    keys = [(-0.45, 0.098, 0.098, 2), (-0.4, 0.112, 0.106, 2), (-0.3, 0.15, 0.116, 2.2), (-0.2, 0.184, 0.124, 2.4), (-0.1, 0.2, 0.126, 2.5), (0, 0.182, 0.12, 2.4), (0.06, 0.152, 0.11, 2.2), (0.1, 0.112, 0.1, 2)]
    rows = [(-0.45, 0), (-0.38, 0)]
    for g in (-0.29, -0.19, -0.09): rows += [(g - 0.016, 0), (g, 0.011), (g + 0.016, 0)]  # three carved lines
    rows += [(0, 0), (0.07, 0), (0.092, 0), (0.1, 0.014)]
    # Columns, with three close ones in front and behind for the lines of the breastbone and the back.
    turn = [math.radians(t) for s in (0, 180) for t in (s, s + 22, s + 44, s + 65, s + 84, s + 90, s + 96, s + 115, s + 136, s + 158)]; rings = []
    # Hollow below: a bowl around the ball, so that it can turn inside.
    for h, r in arc(ball, 0.089, 60, 101, 2): rings.append([Vector((r * math.cos(a), r * math.sin(a), max(h, -0.446))) for a in turn])
    for z, cut in rows:
        w, d, e = through(keys, z); mid = math.sin(max(0, min(1, (z + 0.42) / 0.5)) * math.pi); ring = []
        for a in turn:
            groove = cut + (0.015 * mid if abs(math.cos(a)) < 0.01 else 0); k = 1 - groove / max(w, d); x, y = oval(w, d, e, a)
            # The lines rise to the breastbone, like ribs do.
            ring.append(Vector((x * k, y * k, z + 0.035 * mid * (abs(math.sin(a)) ** 3 - 0.5) * (1 if z < 0.05 else 0))))
        rings.append(ring)
    loft(bm, rings, [JOINT] * 2 + [SKIN] * (len(rings) - 3))
    for s in (-1, 1): cup(bm, (s * 0.27, 0, 0), (s, 0, 0), 0.075, 0.02, 14, foot=(-0.15, 0.088))  # shoulders
    return made('chest', bm)

def collar():
    bm = bmesh.new()
    # A closed ring around the neck, which stays free inside: a foot in the chest, a groove, and a round lip.
    profile = [(0, 0.074), (0, 0.092), (0.09, 0.1), (0.108, 0.1), (0.118, 0.088), (0.128, 0.099), (0.15, 0.097), (0.16, 0.084)]; n = 16
    rings = [[Vector((r * math.cos(i / n * math.tau), r * math.sin(i / n * math.tau), z)) for i in range(n)] for z, r in profile + profile[:1]]
    loft(bm, rings, [JOINT] * 8)
    caps = [f for f in bm.faces if len(f.verts) == n]; bmesh.ops.delete(bm, geom=caps, context='FACES_ONLY'); bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    return made('collar', bm, 50)

if __name__ == '__main__':
    reset(); finish('torso', [pelvis(), spine(), chest(), collar()], 3500, distance=0.25)
