"""The arms of the mannequin: upper_arm, elbow and forearm. All are turned on a lathe, because the game turns them freely around their own axis."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
import bmesh

SIDES = 16
BONE = 0.72  # from joint to joint
GRAIN = 4    # units in 1 UV unit

def ball(r, start, end, steps):
    """Points of a circle around the origin, from one angle to the other in degrees; -90 is the bottom."""
    return [(r * math.cos(a), r * math.sin(a)) for a in (math.radians(start + (end - start) * i / steps) for i in range(steps + 1))]

def turned(name, profile, mat, crisp=30):
    """A closed body from (radius, height) points, bottom to top. The grain runs along it. Edges sharper than `crisp` degrees stay sharp."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); rings = []; along = [0]
    for (r0, z0), (r1, z1) in zip(profile, profile[1:]): along.append(along[-1] + math.hypot(r1 - r0, z1 - z0))
    for r, z in profile:
        rings.append([bm.verts.new((0, 0, z))] * SIDES if r < 1e-5 else [bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (2 * math.pi * i / SIDES for i in range(SIDES))])
    wide = 2 * math.pi * max(r for r, _ in profile) / GRAIN
    for k, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(SIDES):
            j = (i + 1) % SIDES; corners = []
            for v, u, h in ((a[i], i, k), (a[j], i + 1, k), (b[j], i + 1, k + 1), (b[i], i, k + 1)):
                if v not in [c[0] for c in corners]: corners.append((v, u, h))
            f = bm.faces.new([c[0] for c in corners]); f.smooth = True
            for l, (_, u, h) in zip(f.loops, corners): l[uv].uv = (u / SIDES * wide, along[h] / GRAIN)
    for e in bm.edges: e.smooth = e.calc_face_angle(0) < math.radians(crisp)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(material(mat))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

reset()
# Next to the elbow both limbs are cones that stay within 20 degrees of the bone, so they only touch when the arm is bent by 140. Their thin ends hide in the elbow.

# Shoulder ball, a narrow neck, a limb with its swell above the middle, and the cone down to the elbow.
upper = turned('upper_arm', [(0, -0.075)] + ball(0.075, -62, 56, 6) + [
    (0.036, 0.078), (0.047, 0.088), (0.052, 0.12), (0.058, 0.2), (0.060, 0.28), (0.057, 0.37), (0.051, 0.47), (0.048, 0.54), (0.044, 0.585), (0.034, 0.622), (0.024, 0.652), (0.022, BONE - 0.054), (0, BONE - 0.054)], 'skin')

# The elbow ball with a groove around its middle.
elbow = turned('elbow', [(0, -0.062)] + ball(0.062, -65, -6, 3) + [(0.054, -0.004), (0.054, 0.004)] + ball(0.062, 6, 65, 3) + [(0, 0.062)], 'joint')

# The cone out of the elbow, a swell, a slim end, and a turned cuff before the wrist ball, which starts at 0.67.
fore = turned('forearm', [(0, 0.054), (0.022, 0.054), (0.024, 0.068), (0.034, 0.098), (0.045, 0.135), (0.052, 0.18), (0.054, 0.23), (0.050, 0.31), (0.044, 0.42), (0.039, 0.52), (0.037, 0.6),
    (0.036, 0.622), (0.046, 0.63), (0.049, 0.641), (0.049, 0.656), (0.045, 0.668), (0.034, 0.68), (0, 0.68)], 'skin')

finish('arm', [upper, elbow, fore], 1500)
