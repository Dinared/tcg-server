"""What all scripts for models share. Each one builds a part from code and writes it to client/src/models:

    nice -n 19 blender -b --factory-startup -P tools/models/chair.py            # writes chair.glb
    nice -n 19 blender -b --factory-startup -P tools/models/chair.py -- preview /tmp/chair.png

One Blender unit is one unit of the game, 10 cm. Blender's up (+Z) is up in the game, and Blender's -Y points at the player (+Z in the game).
Materials are only names: the game has its own for them. Shading that light alone would not give is in the colours of the corners.
"""
import math, os, sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'client', 'src', 'models')
# The colours are only for previews.
MATERIALS = {'skin': '#f3ead6', 'joint': '#c9b48f', 'wood': '#7d4e2e', 'chair': '#6d4d38', 'cushion': '#8a4038', 'cord': '#b5463c', 'paper': '#d9d2c0', 'metal': '#b08d4f', 'shoe': '#4a3a30', 'face': '#fbf8f0'}

def linear(h):
    return [((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))] + [1]

def reset():
    """An empty scene. Call it first."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.render.threads_mode = 'FIXED'; s.render.threads = 1
    s.world = bpy.data.worlds.new('world')

def material(name):
    """One of MATERIALS, by name. The colours of the corners darken it."""
    if name in bpy.data.materials: return bpy.data.materials[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
    a = t.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Color'; mix = t.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1; mix.inputs[6].default_value = linear(MATERIALS[name]); t.links.new(a.outputs['Color'], mix.inputs[7]); t.links.new(mix.outputs[2], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.7; m.diffuse_color = linear(MATERIALS[name]); return m

def finish(part, objects, budget, ao=0.6, distance=0.5):
    """Applies modifiers, bakes soft shadows into the corners, checks the budget of triangles for the whole file, and exports. Each object keeps its name and its
    origin, which the game places it by. Give every object its materials and UVs before. Objects are baked one by one, so parts do not darken each other."""
    ctx = bpy.context; total = 0
    for o in objects:
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); ctx.view_layer.objects.active = o
        o.modifiers.new('triangles', 'TRIANGULATE'); bpy.ops.object.convert(target='MESH')
        me = o.data; tris = len(me.polygons); total += tris
        if not me.materials: raise SystemExit(f'{o.name} has no material')
        if not me.uv_layers: raise SystemExit(f'{o.name} has no UVs')
        for c in list(me.color_attributes): me.color_attributes.remove(c)
        c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = c; me.color_attributes.render_color_index = 0
        hidden = [x for x in ctx.scene.objects if x is not o and not x.hide_render]
        for x in hidden: x.hide_render = True
        ctx.scene.cycles.samples = 48; ctx.scene.world.light_settings.distance = distance
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        for x in hidden: x.hide_render = False
        # The same for all faces around a corner, so that no edges between triangles show.
        got = {}
        for l in me.loops: got.setdefault(l.vertex_index, []).append(c.data[l.index].color[0])
        for l in me.loops:
            v = got[l.vertex_index]; v = 1 - ao * (1 - min(1, sum(v) / len(v))); c.data[l.index].color = (v, v, v, 1)
        lo = [min(v.co[i] for v in me.vertices) for i in range(3)]; hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
        print(f'PART {o.name}: {tris} triangles, from its origin {[round(x, 3) for x in lo]} to {[round(x, 3) for x in hi]}, {[m.name for m in me.materials]}')
    print(f'TOTAL {part}: {total} of {budget} triangles')
    if total > budget: raise SystemExit('too many triangles')
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args[:1] == ['preview']: return preview(args[1], objects)
    os.makedirs(OUT, exist_ok=True); bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    path = os.path.join(OUT, part + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_animations=False, export_skins=False, export_morph=False, export_normals=True, export_texcoords=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='EXPORT')
    print(f'WROTE {path}: {os.path.getsize(path) // 1024} KB')

def preview(path, objects):
    """Four views in one picture, lit like the game: a three-quarter view from the front and one from behind, from the side, and from below."""
    s = bpy.context.scene; s.cycles.samples = 24; s.cycles.use_denoising = True; s.render.resolution_x = s.render.resolution_y = 640; s.view_settings.view_transform = 'Standard'
    s.world.use_nodes = True; bg = next((n for n in s.world.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg: bg.inputs[0].default_value = linear('#8f9a94'); bg.inputs[1].default_value = 0.8
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 2.6; sun.rotation_euler = (math.radians(35), math.radians(-20), 0); s.collection.objects.link(sun)
    pts = [o.matrix_world @ Vector(c) for o in objects for c in o.bound_box]; mid = (Vector(map(min, zip(*pts))) + Vector(map(max, zip(*pts)))) / 2; r = max((p - mid).length for p in pts)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam; cam.data.lens = 60; shots = []
    for i, d in enumerate([(0.7, -1, 0.6), (-0.7, 1, 0.5), (1, 0, 0.05), (0.5, -0.8, -0.8)]):
        d = Vector(d).normalized(); cam.location = mid + d * r * 3.9; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); s.render.filepath = f'{path}.{i}.png'; bpy.ops.render.render(write_still=True); shots.append(s.render.filepath)
    import numpy as np
    px = []
    for f in shots:
        im = bpy.data.images.load(f); a = np.empty(640 * 640 * 4, dtype=np.float32); im.pixels.foreach_get(a); px.append(a.reshape(640, 640, 4)); os.remove(f)
    sheet = np.vstack([np.hstack(px[2:]), np.hstack(px[:2])]); out = bpy.data.images.new('sheet', 1280, 1280); out.pixels.foreach_set(sheet.ravel()); out.filepath_raw = os.path.abspath(path); out.file_format = 'PNG'; out.save(); print('PREVIEW', path)
