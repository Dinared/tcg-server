"""
Makes the picture of the room around the table, client/src/surroundings.jpg:

    blender -b -P tools/room.py -- [output.jpg] [width] [samples] [cpu]

It uses the graphics card when Blender can. A card or driver that fails takes all of Blender down with it; then write `cpu` at the end.
1 unit here is the height of the camera over the floor, so the walls stand exactly where `WALLS` in client/src/room.ts says. Everything stands flat
against a wall: the game paints the picture on the walls and the floor, and what stands further out bends when you move. The floor stays free for
the table. Every shape, colour and picture on the walls is made here.
"""
import math, os, random, sys
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CPU = 'cpu' in args
args = [a for a in args if a != 'cpu']
OUT = os.path.abspath(args[0]) if args else os.path.join(ROOT, 'client/src/surroundings.jpg')
WIDTH = int(args[1]) if len(args) > 1 else 4096
SAMPLES = int(args[2]) if len(args) > 2 else 96

# The same numbers as WALLS. The room is as wide to every side, and the ceiling is this high over the floor.
SIDE, TALL = 9, 3.5
random.seed(64)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Materials

def rgb(code):
    """A colour as in CSS, as the numbers light is counted in."""
    c = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1)

def material(name, color, rough=0.75, speckle=0.0, scale=6.0, stretch=(1, 1, 1), glow=0.0):
    """One colour, a little lighter and darker in places. Stretched, that looks like the grain of wood."""
    m = bpy.data.materials.new(name)
    n, link = m.node_tree.nodes, m.node_tree.links.new
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = rgb(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = 0.25
    if glow:
        b.inputs['Emission Color'].default_value = rgb(color)
        b.inputs['Emission Strength'].default_value = glow
    if speckle:
        at, size, noise, ramp = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeValToRGB')
        size.inputs['Scale'].default_value = stretch
        noise.inputs['Scale'].default_value = scale
        noise.inputs['Detail'].default_value = 5
        r, g, bl, _ = rgb(color)
        for stop, k in zip(ramp.color_ramp.elements, (1 - speckle, 1 + speckle)):
            stop.color = (r * k, g * k, bl * k, 1)
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.7
        link(at.outputs['Object'], size.inputs['Vector'])
        link(size.outputs['Vector'], noise.inputs['Vector'])
        link(noise.outputs['Fac'], ramp.inputs['Fac'])
        link(ramp.outputs['Color'], b.inputs['Base Color'])
    return m

plaster = material('plaster', '#8fa39a', 0.95, 0.05, 3)
panel = material('panel', '#5d7168', 0.7, 0.06, 4)
rail = material('rail', '#51635b', 0.65)
ceiling = material('ceiling', '#c9beaa', 0.95, 0.03, 2)
oak = material('oak', '#8a6241', 0.6, 0.25, 5, (1, 1, 9))
beam = material('beam', '#7a5638', 0.7, 0.25, 4, (1, 9, 9))
dark = material('dark', '#4a3527', 0.7, 0.2, 5, (1, 1, 9))
brass = material('brass', '#b08d52', 0.45)
cream = material('cream', '#d9ccb2', 0.9, 0.04, 8)
cork = material('cork', '#a98058', 0.95, 0.25, 60)
clay = material('clay', '#a9654a', 0.85, 0.1, 10)
leaf = [material(f'leaf {i}', c, 0.6, 0.15, 12) for i, c in enumerate(('#4f7a4a', '#5f8a52', '#3f6a47'))]
curtain = material('curtain', '#a3705c', 0.95, 0.08, 8, (8, 8, 1))
seat = material('seat', '#94604f', 0.95, 0.06, 20)
lamp = material('lamp', '#ffe2b8', 1, glow=2.2)
# Muted, so that nothing on the shelves is brighter than a card.
goods = [material(f'goods {i}', c, 0.7) for i, c in enumerate((
    '#8f4a3f', '#a8673f', '#b8924f', '#6f8456', '#4c7470', '#4d6587', '#6a5680', '#8d5a70', '#b3a78e', '#5a5f66'))]

# Shapes. Each belongs to a wall: `u` goes to the right as you face it, `z` up, and `d` from the wall into the room.

WALL = {name: Matrix.Rotation(math.radians(a), 4, 'Z') @ Matrix.Translation((0, SIDE, 0)) for name, a in (('ahead', 0), ('left', 90), ('behind', 180), ('right', -90))}
WALL['room'] = Matrix.Diagonal((1, -1, 1, 1))

def add(mesh, wall, at, mat, turn=None):
    o = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(o)
    u, z, d = at
    o.matrix_world = WALL[wall] @ Matrix.Translation((u, -d, z)) @ (turn or Matrix())
    if mat:
        mesh.materials.append(mat)
    return o

def box(wall, u, z, d, wide, tall, deep, mat, bevel=0.0, turn=None):
    """From its middle for `u` and its lower edge for `z`; `d` is how far its back is from the wall."""
    x, y, h = wide / 2, deep / 2, tall / 2
    mesh = bpy.data.meshes.new('box')
    mesh.from_pydata([(a * x, b * y, c * h) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], [],
                     [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    o = add(mesh, wall, (u, z + h, d + y), mat, turn)
    if bevel:
        m = o.modifiers.new('bevel', 'BEVEL')
        m.width, m.segments = bevel, 2
    return o

def flat(wall, points, d, mat):
    """A flat shape on the wall."""
    mesh = bpy.data.meshes.new('flat')
    mesh.from_pydata([(u, 0, z) for u, z in points], [], [range(len(points))])
    return add(mesh, wall, (0, 0, d), mat)

def disc(wall, u, z, d, r, mat, start=0, end=360, n=48):
    return flat(wall, [(u + r * math.cos(math.radians(start + (end - start) * i / n)), z + r * math.sin(math.radians(start + (end - start) * i / n))) for i in range(n + (end - start < 360))], d, mat)

def tube(wall, u, z, d, r, tall, mat, top=None, n=40):
    """A round thing standing up."""
    top = r if top is None else top
    ring = [(math.cos(2 * math.pi * i / n), math.sin(2 * math.pi * i / n)) for i in range(n)]
    mesh = bpy.data.meshes.new('tube')
    mesh.from_pydata([(x * r, y * r, 0) for x, y in ring] + [(x * top, y * top, tall) for x, y in ring], [],
                     [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [range(n - 1, -1, -1), range(n, 2 * n)])
    return add(mesh, wall, (u, z, d), mat)

# The room itself

def shell():
    s, t = SIDE, 0.2
    # Carpet tiles, each a little different.
    m = material('carpet', '#6f6d64', 1)
    n, link = m.node_tree.nodes, m.node_tree.links.new
    at, tiles, fibre, mix = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexBrick'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeMix')
    tiles.offset, tiles.squash = 0, 1
    for key, value in (('Color1', rgb('#6f6d64')), ('Color2', rgb('#74726a')), ('Mortar', rgb('#67655d')), ('Scale', 1), ('Mortar Size', 0.006), ('Mortar Smooth', 0.6), ('Brick Width', 0.6), ('Row Height', 0.6)):
        tiles.inputs[key].default_value = value
    fibre.inputs['Scale'].default_value, fibre.inputs['Detail'].default_value = 40, 6
    mix.data_type, mix.blend_type = 'RGBA', 'SOFT_LIGHT'
    mix.inputs['Factor'].default_value = 0.35
    link(at.outputs['Object'], tiles.inputs['Vector'])
    link(at.outputs['Object'], fibre.inputs['Vector'])
    link(tiles.outputs['Color'], mix.inputs['A'])
    link(fibre.outputs['Fac'], mix.inputs['B'])
    link(mix.outputs['Result'], n['Principled BSDF'].inputs['Base Color'])
    box('room', 0, -t, -s, 2 * s, t, 2 * s, m)
    box('room', 0, TALL, -s, 2 * s, t, 2 * s, ceiling)
    # A darker band around the carpet follows the walls.
    band = material('band', '#5b6660', 1, 0.08, 40)
    for w in ('ahead', 'left', 'behind', 'right'):
        box(w, 0, 0, 0.75, 2 * s - 1.5, 0.002, 0.16, band)
        box(w, 0, 0, -t, 2 * s + 2 * t, TALL, t, plaster)
        box(w, 0, 0, 0, 2 * s, 0.95, 0.02, panel)
        box(w, 0, 0, 0.02, 2 * s, 0.14, 0.03, rail, 0.008)
        box(w, 0, 0.93, 0.02, 2 * s, 0.05, 0.04, rail, 0.012)
        box(w, 0, TALL - 0.12, 0, 2 * s, 0.12, 0.07, cream, 0.02)
        for i in range(20):
            box(w, -s + 0.45 + 0.9 * i, 0.22, 0.02, 0.7, 0.62, 0.015, rail, 0.006)
    for i in range(-3, 4):
        box('room', i * 2.5, TALL - 0.13, -s, 0.2, 0.13, 2 * s, beam, 0.012)

def lamps():
    """Flat lamps on the ceiling. The light itself comes evenly from all of the ceiling, and a little from the floor, so that nothing throws a hard shadow."""
    for z, power, color, turn in ((TALL - 0.2, 900, '#fff0dc', 0), (0.05, 420, '#ffe6cc', math.pi)):
        light = bpy.data.lights.new('light', 'AREA')
        light.size, light.energy, light.color = 2 * SIDE - 1, power, rgb(color)[:3]
        o = bpy.data.objects.new('light', light)
        scene.collection.objects.link(o)
        o.matrix_world = Matrix.Translation((0, 0, z)) @ Matrix.Rotation(turn, 4, 'X')
        o.visible_camera = o.visible_glossy = False
    for x in (-6.25, -3.75, -1.25, 1.25, 3.75, 6.25):
        for y in (-6.6, -2.2, 2.2, 6.6):
            tube('room', x, TALL - 0.09, y, 0.36, 0.09, brass)
            tube('room', x, TALL - 0.1, y, 0.33, 0.012, lamp)

# Furniture

def shelf(wall, u, wide, tall, rows, deep=0.26):
    """Shelves full of boxes, folders and games."""
    box(wall, u, 0, 0, wide, tall, 0.03, dark)
    for side in (-1, 1):
        box(wall, u + side * (wide / 2 - 0.02), 0, 0, 0.04, tall, deep, oak, 0.005)
    step = (tall - 0.14) / rows
    for r in range(rows + 1):
        box(wall, u, 0.1 + r * step, 0, wide, 0.035, deep, oak, 0.005)
    box(wall, u, 0, 0.02, wide - 0.08, 0.1, deep - 0.05, dark)
    for r in range(rows):
        z, x, end = 0.135 + r * step, u - wide / 2 + 0.06, u + wide / 2 - 0.06
        room = step - 0.06
        while x < end - 0.05:
            kind = random.random()
            if kind < 0.5:  # A row of folders or boxes of one kind.
                w, h, m = random.uniform(0.045, 0.085), room * random.uniform(0.65, 0.92), random.choice(goods)
                for _ in range(random.randint(3, 8)):
                    if x + w > end: break
                    box(wall, x + w / 2, z, 0.05, w * 0.94, h, deep - 0.09, m, 0.004)
                    box(wall, x + w / 2, z + h * 0.62, deep - 0.04, w * 0.6, h * 0.16, 0.002, cream)
                    x += w
            elif kind < 0.8:  # Games lying on each other.
                w, y = random.uniform(0.26, 0.38), z
                if x + w > end: break
                while y < z + room * 0.7:
                    h = random.uniform(0.045, 0.08)
                    box(wall, x + w / 2 + random.uniform(-0.012, 0.012), y, 0.04, w * random.uniform(0.86, 0.96), h, deep - 0.08, random.choice(goods), 0.004)
                    y += h
                x += w
            elif kind < 0.92:  # One box with its front to you.
                w, h = random.uniform(0.2, 0.3), room * random.uniform(0.7, 0.9)
                if x + w > end: break
                a, b = random.sample(goods, 2)
                box(wall, x + w / 2, z, 0.05, w * 0.92, h, deep - 0.1, a, 0.005)
                disc(wall, x + w / 2, z + h / 2, deep - 0.045, w * 0.27, b)
                x += w
            else:
                x += random.uniform(0.05, 0.14)
            x += 0.012

def frame(wall, u, z, wide, tall, wood=dark):
    for side in (-1, 1):
        box(wall, u + side * wide / 2, z - tall / 2 - 0.025, 0, 0.05, tall + 0.05, 0.05, wood, 0.006)
        box(wall, u, z + side * tall / 2 - 0.025, 0, wide, 0.05, 0.05, wood, 0.006)

def paint(name):
    return material('paint ' + name, name, 0.95)

def picture(wall, u, z, wide, tall, kind, colors):
    """A framed picture. The back is the first colour, further forms take the next ones."""
    c, x, y = [paint(k) for k in colors], wide / 2, tall / 2
    frame(wall, u, z, wide, tall)
    d = 0.012
    box(wall, u, z - y, 0, wide, tall, d, c[0])
    if kind == 'hills':
        disc(wall, u + x * 0.3, z + y * 0.35, d + 0.002, min(x, y) * 0.32, c[1])
        for i, m in enumerate(c[2:]):
            low, phase = y * (0.1 - 0.42 * i), 1.7 * i + u
            top = [(u - x + wide * k / 30, z + low + y * 0.16 * math.sin(k / 30 * 6 + phase) + y * 0.07 * math.sin(k / 30 * 13 + 2 * phase)) for k in range(31)]
            flat(wall, [(u - x, z - y), *top, (u + x, z - y)], d + 0.004 + 0.002 * i, m)
    elif kind == 'moon':
        r = min(x, y) * 0.55
        disc(wall, u, z + y * 0.15, d + 0.002, r, c[1])
        disc(wall, u + r * 0.42, z + y * 0.15 + r * 0.18, d + 0.004, r * 0.86, c[0])
        for i in range(9):
            disc(wall, u + random.uniform(-0.85, 0.85) * x, z + random.uniform(-0.85, 0.85) * y, d + 0.006, 0.012, c[1], n=8)
        for i, m in enumerate(c[2:]):
            disc(wall, u + (i - 0.5) * x * 0.7, z - y, d + 0.007 + 0.001 * i, x * 0.62, m, 0, 180)
    elif kind == 'rings':
        for i in range(6):
            disc(wall, u, z, d + 0.002 * (i + 1), min(x, y) * (0.88 - 0.14 * i), c[1 + i % (len(c) - 1)])
    elif kind == 'tower':
        disc(wall, u, z + y * 0.2, d + 0.002, min(x, y) * 0.7, c[1])
        for k, h, w in ((-0.42, 0.75, 0.2), (0.4, 0.95, 0.2), (0, 1.3, 0.26)):
            a, b = u + k * x, z - y + h * y
            flat(wall, [(a - w * x, z - y), (a - w * x, b), (a + w * x, b), (a + w * x, z - y)][::-1], d + 0.004, c[2])
            flat(wall, [(a - w * x * 1.35, b), (a, b + 0.32 * y), (a + w * x * 1.35, b)][::-1], d + 0.005, c[3])

def plant(wall, u, d, size, z=0.0):
    tube(wall, u, z, d, 0.1 * size, 0.24 * size, clay, 0.135 * size)
    for i in range(26):
        # A leaf: a long flat diamond that leans outwards.
        a, tilt, long, w = random.uniform(0, 2 * math.pi), random.uniform(0.1, 0.85), size * random.uniform(0.45, 0.85), size * random.uniform(0.045, 0.075)
        mesh = bpy.data.meshes.new('leaf')
        mesh.from_pydata([(0, 0, 0), (w, 0.02 * size, long * 0.5), (0, 0.16 * size, long), (-w, 0.02 * size, long * 0.5)], [], [(0, 1, 2, 3)])
        # No leaf goes through the wall behind it.
        reach = Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(-tilt, 4, 'X')
        tip = reach @ Vector((0, 0.16 * size, long))
        if -tip.y + d < 0.05: reach = Matrix.Rotation(math.pi - a, 4, 'Z') @ Matrix.Rotation(-tilt * 0.4, 4, 'X')
        add(mesh, wall, (u, z + 0.22 * size, d), random.choice(leaf), reach)

def window(wall, u, wide=1.7, low=1.0, tall=1.85):
    """Soft daylight. Only a pale garden shows, so nobody looks out for long."""
    m = bpy.data.materials.new('daylight')
    n, link = m.node_tree.nodes, m.node_tree.links.new
    n.remove(n['Principled BSDF'])
    at, split, ramp, glow = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeSeparateXYZ'), n.new('ShaderNodeValToRGB'), n.new('ShaderNodeEmission')
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = rgb('#b9c2a0'), rgb('#cfdcd8')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.25, 0.6
    glow.inputs['Strength'].default_value = 0.95
    link(at.outputs['Generated'], split.inputs[0])
    link(split.outputs['Z'], ramp.inputs['Fac'])
    link(ramp.outputs['Color'], glow.inputs['Color'])
    link(glow.outputs[0], n['Material Output'].inputs['Surface'])
    box(wall, u, low, 0, wide, tall, 0.01, m)
    hills = [material('far trees', '#9fb08c', 1, glow=0.35), material('near trees', '#7f9a74', 1, glow=0.3)]
    for i, h in enumerate(hills):
        top = [(u - wide / 2 + wide * k / 40, low + tall * (0.36 - 0.13 * i) + 0.07 * math.sin(k * 0.45 + u * 3 + i) + 0.035 * math.sin(k * 1.3 + u)) for k in range(41)]
        flat(wall, [(u - wide / 2, low), *top, (u + wide / 2, low)][::-1], 0.012 + 0.002 * i, h)
    mid = low + tall / 2
    frame(wall, u, mid, wide, tall, cream)
    box(wall, u, low, 0.015, 0.04, tall, 0.03, cream, 0.005)
    box(wall, u, low + tall * 0.66, 0.015, wide, 0.035, 0.03, cream, 0.005)
    box(wall, u, low - 0.07, 0, wide + 0.3, 0.05, 0.17, cream, 0.01)
    box(wall, u, low + tall + 0.13, 0.09, wide + 0.95, 0.03, 0.03, brass, 0.01)
    # Curtains in folds.
    for side in (-1, 1):
        at, w, rows = u + side * (wide / 2 + 0.2), 0.42, 60
        mesh = bpy.data.meshes.new('curtain')
        folds = [(w * (k / rows - 0.5), 0.028 * math.sin(k / rows * 2 * math.pi * 5)) for k in range(rows + 1)]
        mesh.from_pydata([(x * s, y, z) for z, s in ((0, 1), (tall + 0.4, 0.92)) for x, y in folds], [], [(k, k + 1, rows + 2 + k, rows + 1 + k) for k in range(rows)])
        for p in mesh.polygons: p.use_smooth = True
        add(mesh, wall, (at, low - 0.26, 0.1), curtain)

def cabinet(wall, u, wide, doors, tall=0.88, deep=0.3):
    box(wall, u, 0.08, 0, wide, tall - 0.08, deep, oak, 0.008)
    box(wall, u, 0, 0, wide - 0.1, 0.08, deep - 0.05, dark)
    box(wall, u, tall, 0, wide + 0.06, 0.04, deep + 0.03, dark, 0.01)
    w = wide / doors
    for i in range(doors):
        x = u - wide / 2 + w * (i + 0.5)
        box(wall, x, 0.13, deep, w - 0.04, tall - 0.18, 0.012, oak, 0.006)
        box(wall, x + (w / 2 - 0.09) * (1 if i % 2 == 0 else -1), tall * 0.55, deep + 0.012, 0.018, 0.12, 0.018, brass, 0.005)

def bench(wall, u, wide):
    box(wall, u, 0.0, 0.03, wide - 0.12, 0.3, 0.3, dark)
    box(wall, u, 0.3, 0.02, wide, 0.12, 0.38, seat, 0.03)
    n = round(wide / 0.6)
    for i in range(n):
        box(wall, u - wide / 2 + wide / n * (i + 0.5), 0.42, 0.02, wide / n - 0.015, 0.42, 0.1, seat, 0.03)

def door(wall, u, wide=1.7, tall=2.25):
    glass = material('glass', '#8ea29b', 0.5, glow=0.12)
    for side in (-1, 1):
        x, w = u + side * wide / 4, wide / 2 - 0.02
        box(wall, x, 0, 0, w, tall, 0.05, oak, 0.006)
        box(wall, x, 1.05, 0.05, w - 0.26, tall - 1.25, 0.006, glass)
        box(wall, x, 1.05 + (tall - 1.25) / 2, 0.055, w - 0.26, 0.03, 0.01, oak)
        box(wall, x, 0.16, 0.05, w - 0.26, 0.7, 0.012, oak, 0.008)
        box(wall, u + side * 0.07, 0.85, 0.05, 0.025, 0.28, 0.035, brass, 0.008)
        box(wall, u + side * (wide / 2 + 0.06), 0, 0, 0.12, tall + 0.12, 0.08, dark, 0.008)
    box(wall, u, tall, 0, wide + 0.24, 0.12, 0.08, dark, 0.008)

def board(wall, u, z, wide, tall):
    box(wall, u, z - tall / 2, 0, wide, tall, 0.02, cork)
    frame(wall, u, z, wide, tall, oak)
    notes = [paint(c) for c in ('#cfc4a8', '#b9c0b0', '#c9ab84', '#a9b6bd')]
    for i in range(7):
        for k in (-0.24, 0.24):
            w, h = random.uniform(0.13, 0.19), random.uniform(0.18, 0.26)
            box(wall, u - wide / 2 + wide * (i + 0.5) / 7, z + k * tall - h / 2 + random.uniform(-0.03, 0.03), 0.02, w, h, 0.003, random.choice(notes),
                turn=Matrix.Rotation(random.uniform(-0.08, 0.08), 4, 'Y'))

def pennants(wall, start, end, z):
    """A string of small flags."""
    n = round((end - start) / 0.34)
    line = lambda k: z - 0.17 * math.sin(math.pi * ((k / n * 3) % 1))
    for i in range(n):
        a, b = start + (end - start) * i / n, start + (end - start) * (i + 1) / n
        flat(wall, [(a + 0.03, line(i)), ((a + b) / 2, line(i + 0.5) - 0.24), (b - 0.03, line(i + 0.999))], 0.09, goods[(i * 3) % 8])

# What stands where

def furnish():
    # Ahead: shelves on both sides of a large picture with a cabinet below it.
    for u in (-7.1, -5.2, -3.3, 3.3, 5.2, 7.1):
        shelf('ahead', u, 1.8, 2.45, 6)
    cabinet('ahead', 0, 3.6, 6)
    picture('ahead', 0, 1.95, 2.7, 1.45, 'hills', ('#b9a68a', '#cf9f66', '#7f8f8a', '#5f7a74', '#47605c'))
    plant('ahead', -1.55, 0.2, 0.62, 0.92)
    plant('ahead', 1.55, 0.2, 0.62, 0.92)
    pennants('ahead', -2.2, 2.2, 3.2)
    # Left: windows, so that the daylight comes from where the sun of the game stands.
    for u in (-6.3, -2.1, 2.1, 6.3):
        window('left', u)
        bench('left', u, 2.4)
    for u in (-8.45, -4.2, 0, 4.2, 8.45):
        plant('left', u, 0.32, 1.15)
    # Right: pictures over cabinets, and shelves in the corners.
    for u in (-7.4, 7.4):
        shelf('right', u, 1.9, 2.45, 6)
    for u in (-3.9, 0, 3.9):
        cabinet('right', u, 3.0, 5)
    art = (('moon', ('#3f4d63', '#c2b48c', '#56677a', '#34405a')), ('tower', ('#a98a6b', '#c7a878', '#5a5570', '#8a4f45')), ('rings', ('#6d7f72', '#c0a878', '#8f5a48', '#4e6a68')),
           ('hills', ('#a7b0a4', '#c98f62', '#8a7f94', '#6a6680', '#4c4d66')), ('moon', ('#5b4d63', '#cbb98f', '#7d6a72', '#4a4058')))
    for u, (kind, colors) in zip((-4.6, -2.3, 0, 2.3, 4.6), art):
        picture('right', u, 2.0, 1.15, 1.55, kind, colors)
    for u in (-1.95, 1.95):
        plant('right', u, 0.26, 1.2)
    for u in (-3.4, 3.4):
        for i in range(5):
            h = random.uniform(0.12, 0.2)
            box('right', u - 0.6 + 0.3 * i, 0.92, 0.06, 0.22, h, 0.18, goods[(i * 3 + 1) % 10], 0.005)
    # Behind: the way in, a board for notes and benches.
    door('behind', 0)
    board('behind', -3.2, 1.95, 2.5, 1.3)
    picture('behind', 3.2, 1.95, 2.3, 1.35, 'hills', ('#8fa0a8', '#d0b98a', '#93866f', '#77694f', '#5b5142'))
    bench('behind', -3.2, 3.0)
    bench('behind', 3.2, 3.0)
    for u in (-6.9, 6.9):
        shelf('behind', u, 1.9, 2.45, 6)
    for u in (-5.3, -1.35, 1.35, 5.3):
        plant('behind', u, 0.3, 1.1)

def camera():
    data = bpy.data.cameras.new('camera')
    data.type = 'PANO'
    data.panorama_type = 'EQUIRECTANGULAR'
    data.clip_start = 0.01
    o = bpy.data.objects.new('camera', data)
    scene.collection.objects.link(o)
    # The middle of the picture is the right wall, as the shader in room.ts wants it.
    o.matrix_world = Matrix.Translation((0, 0, 1)) @ Matrix.Rotation(math.radians(-90), 4, 'Z') @ Matrix.Rotation(math.radians(90), 4, 'X')
    scene.camera = o

def device():
    """The graphics card when Cycles finds one, else half of the processor, so that the computer stays usable."""
    p = bpy.context.preferences.addons['cycles'].preferences
    for kind in () if CPU else ('HIP', 'OPTIX', 'CUDA', 'ONEAPI'):
        try:
            p.compute_device_type = kind
        except TypeError:
            continue  # This Blender was built without it.
        p.refresh_devices()
        found = [d for d in p.devices if d.type == kind]
        if found:
            for d in p.devices:
                d.use = d.type == kind
            scene.cycles.device = 'GPU'
            return f'{kind}: ' + ', '.join(d.name for d in found)
    p.compute_device_type = 'NONE'
    scene.cycles.device = 'CPU'
    scene.render.threads_mode, scene.render.threads = 'FIXED', max(1, min(8, (os.cpu_count() or 2) // 2))
    return f'CPU, {scene.render.threads} threads'

shell()
lamps()
furnish()
camera()

r, c = scene.render, scene.cycles
r.engine = 'CYCLES'
print('Renders on', device(), flush=True)
c.samples, c.use_denoising, c.denoiser = SAMPLES, True, 'OPENIMAGEDENOISE'
c.max_bounces = 8
c.sample_clamp_indirect = 4
r.resolution_x, r.resolution_y, r.resolution_percentage = WIDTH, WIDTH // 2, 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.exposure = -0.3  # A little darker than the cards.
r.image_settings.file_format = 'JPEG'
r.image_settings.quality = 86
r.filepath = OUT
bpy.ops.render.render(write_still=True)
